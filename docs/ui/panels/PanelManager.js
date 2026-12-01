// Panel registry + layout management for the unified panel/window system.
//
// Owns the cross-panel concerns: which panels exist, their dock order,
// drag-to-reorder inside #dock, dock<->float<->side-dock transitions,
// content lifecycle ('persistent' content is built once; 'rebuild' content is
// built lazily on first expand and torn down/rebuilt when the active
// structure changes), and layout persistence in localStorage (single
// versioned key, like the theme).
//
// Per-window DOM/behavior lives in PanelWindow.js; the wide side dock's pane
// plumbing (tabs, resize handle, drop zone) lives in SideDock.js.

import { PanelWindow, applyEdgeAnchors } from './PanelWindow.js';
import { onClearLocalData } from '../../state/structurePrefs.js';
import {
  initSideDock, sideDockPanel, sideUndockPanel,
  setSideDockCollapsed, setSideDockSide, refreshSideDock, getSideDockLayout,
  sideDockOverlapPx, refreshSideDockTabs,
  applySideDockLayout, resetSideDockLayout, wantsSideDockDrop,
  sideDockDropSideAt, updateSideDockHint,
} from './SideDock.js';
import { isStoreFeature, isStoreFeatureEnabled, setStoreFeatureEnabled, recordFeatureStore } from './featureStore.js';

const LS_KEY = 'panelLayout';
// Historical persisted field name: panelLayout.rightDock predates the Side dock rename.
// v4: eos/landscape reverted to main-dock CONTROLS windows with separate
// side-dock plots windows (eosPlots/landscapePlots) — v3 blobs (one dev
// iteration) are migrated by dropping their eos/landscape entries (which
// meant "merged window, side dock, closed" — a shape that no longer exists).
// v3: `docked` (boolean) became `dock` ('left'|'right'|false — the side dock
// is the wide tabbed pane), plus per-panel `closed` (closeMode:'hide' windows
// detached from the DOM) and the top-level `rightDock` block (tab order,
// front tab, collapsed, pane fraction). v2 blobs are migrated; the old
// eos/landscape/splitDemo entries (collapsed main-dock stubs) are dropped so
// the new defaults apply.
// v2: pos is the INHERENT position, per axis anchored to the nearest viewport
// edge at capture time (v1 stored absolute left/top rect readings; no
// migration — a v1 blob is simply discarded).
// Persisted panel.dock values remain 'left'/'right'; only their UI names changed.
const LAYOUT_VERSION = 4;
const SAVE_DEBOUNCE_MS = 250;
const DOCK_GAP = 10; // gap between the dock's right edge and displaced windows
// How far past the dock's right edge a dock-drag must travel before the panel
// is pulled out. Also the hysteresis gap against wantsDockDrop (which triggers
// at the edge itself), so a pulled-out panel doesn't immediately re-dock.
const DRAG_OUT_PX = 24;
// A phone, not merely a narrow window. The compact workflow — the Structure
// window's bottom-sheet home, the dock-sweep of ordinary floats, the folded
// scene toolbars — is built for a hand-held screen. The old '(max-width:1024px)'
// keyed off the WINDOW, so a desktop with a shrunk window, or a tablet, got
// swept into the phone layout. Key off the physical SCREEN instead: its short
// edge stays large on a desktop no matter how narrow the window is, sits at
// ~768 on the smallest tablet, and only a phone reports <=600.
const PHONE_SCREEN_SHORT_EDGE = 600;
// null = use the real screen; true/false pins the answer. The headless browser
// reports screen==viewport and can't emulate a hand-held device, so the mobile
// tests drive the workflow through setPhoneScreenOverride() (see below). Backed
// by sessionStorage so the pin survives a reload — a real phone reloaded is
// still a phone — and seeded from it here at module load.
const PHONE_OVERRIDE_KEY = 'cvForcePhoneScreen';
function readStoredPhoneOverride() {
  try {
    const v = sessionStorage.getItem(PHONE_OVERRIDE_KEY);
    return v === null ? null : v === '1';
  } catch { return null; }
}
let phoneScreenOverride = readStoredPhoneOverride();
function isPhoneScreen() {
  if (phoneScreenOverride !== null) return phoneScreenOverride;
  const s = window.screen;
  return Math.min(s.width, s.height) <= PHONE_SCREEN_SHORT_EDGE;
}
// Windows that keep floating on a compact viewport instead of being swept
// into the main dock. They are the scene's own toolbars, not content windows.
const MOBILE_EXEMPT_IDS = new Set(['view', 'measure']);

// ---- compact round-icon mode --------------------------------------------
// Extra scene width kept free before the floating toolbars collapse to icons,
// so they compact slightly before literally touching.
const COMPACT_SAFETY_GAP_PX = 24;
// Vertical gap between stacked compact icons / their unfolded toolbars.
const COMPACT_STACK_GAP_PX = 20;

// Behavior preferences (the drag-into/out-of-dock toggles in Settings). Kept
// in their own localStorage key, NOT in the versioned panelLayout blob: they
// must survive both Reset UI (which clears LS_KEY) and layout version bumps.
const PREFS_KEY = 'panelPrefs';
const panelPrefDefaults = {
  dragIntoDock: true,
  dragOutOfDock: true,
  // Touch has no hover and no cursor to aim with, so a finger on the title bar
  // is indistinguishable from a finger starting a scroll. Handle-only drag is
  // the touch default; a stored pref (Settings) still wins.
  dragByHandleOnly: window.matchMedia('(pointer: coarse)').matches,
  smallDragHandles: false, // collapsed-bar handles: original thin always-visible strip
  exportGpuMemoryGiB: 1, // PNG export render-surface GPU memory budget (GiB)
  trajectoryMemoryGiB: 2, // memory a loaded trajectory's frames may take (GiB, ui/TrajectoryMemoryLimit.js)
  hideRaytraceWarning: false, // "Don't show again" on the tracer performance modal
  hideLeaveWarning: false, // Settings ▸ "Disable reload warning" (ui/LeaveGuard.js)
  collapsePotentialCaveat: false, // the potentials' accuracy warning folded to its ⚠ (atomistic/potentialNotice.js)
  releaseNoteSeen: '', // id of the newest release note dismissed for good (ui/ReleaseNote.js)
  legendTransparent: false, // Composition Display: no window chrome, swatches+text only
  legendContent: 'atoms', // Composition Display rows: 'atoms' | 'polyhedra' | 'both'
  legendMergeColours: false, // Composition Display: polyhedron rows of similar colours share one
  // Symmetry window ▸ Symmetry elements: the key's open/closed state (open
  // the first time), the single-element list's (closed), and the legend on
  // the scene and in exports (ui/SymmetryLegendWidget.js), off until asked for.
  symmetryKeyOpen: true,
  symmetryPicksOpen: false,
  symmetryLegendInExports: false,
  // The on-canvas background picker: a 54px drag-and-resize affordance that
  // competes with the scene's own gestures and takes the corner a phone
  // needs for the compact icons. Off by default everywhere — a stored choice
  // (Visual ▸ "Background picker on canvas") always wins.
  backgroundDot: false,
  axisStepButtons: 'longpress', // 'on'|'off'|'longpress' for View step-rotate arrows
  axisStepDeg: 5, // degrees one View ▲/▼ click turns, all six axes (ui/AxisStepAngle.js)
  // Visual ▸ "Icon-only toolbars": fold Measure/View to round icons at any
  // window size. Independent of the phone workflow — it never sends the
  // Structure window to its bottom-sheet home.
  forceCompactIcons: false,
  // Visual ▸ Camera ▸ "Rotate & pan speed" slider. Multiplier on mouse/touch
  // rotate + pan sensitivity; 1 = the tuned default, <1 slower, >1 faster.
  cameraSpeedFactor: 1,
  // Trajectory player ▸ "Recenter each step": re-center the camera on the
  // (possibly drifting) structure on every frame change. Off by default — a
  // fixed-cell MD doesn't need it; a relaxation/optimization that translates
  // the structure does.
  trajRecenterEachStep: false,
  // PET-MAD controls ▸ "threads": 'auto' or a CPU thread count as a string
  // (ui/BackendPanel/AtomisticPanels.js bindThreadsSelect).
  mlipThreads: 'auto',
  // PET-MAD controls ▸ model: the selected model (a built-in file name or a
  // catalogue/link URL), the catalogues the user added (with a snapshot of
  // each, so the list works offline) and single models added by link
  // (ui/BackendPanel/PetModelList.js).
  mlipModel: '',
  petCatalogues: [],
  petLinks: [],
  // ASE controls ▸ server: the address last connected to, and the model picked
  // when the server offers several (AtomisticPanels.js).
  aseServerUrl: '',
  aseModel: '',
  // Lattice Plots ▸ card heights the user dragged, px by plot id
  // (ui/LatticePlotsPanel.js); empty = every card flex-shares the stack.
  latticePlotHeights: {},
  // Font size of every Plotly chart (ui/plotFontScale.js), and the older
  // size per plot id it replaces (read once, then emptied).
  plotFontScale: 1,
  plotFontScales: {},
  // EOS Plots ▸ "V vs P": the P-V card drawn as V(P), pressure across
  // (ui/EOSPlotsPanel.js).
  eosPlotFlipPV: false,
  // Files ▸ Structure info: whether the section is unfolded
  // (ui/FileStructureSummary.js).
  fileStructureInfoOpen: false,
  // Loading a CIF that gives standard uncertainties: the "read the errors"
  // answer last given (ui/CifSymmetryLoad.js), offered as the next default.
  // Reading them is the default until the user says no once.
  readCifErrors: true,
  // Files ▸ structure list: the height (px) it may grow to before it
  // scrolls, set by dragging its bottom bar; 0 = the default
  // (ui/FileBrowswerPanel.js LIST_DEFAULT_PX).
  fileListMaxHeight: 0,
  // Settings ▸ Storage ▸ "Keep structures after reload": store the loaded
  // structures in this browser and load them back at start-up
  // (ui/KeepStructures.js). Off until the user turns it on.
  keepStructures: false,
  // Showroom window (ui/ShowroomPanel.js): mode, turn axis/direction/speed,
  // frame rate, resolution, area — one object, validated field by field there.
  showroom: {},
};
const panelPrefs = { ...panelPrefDefaults };

function loadPanelPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      // Every known pref loads from storage when its type matches the default
      // (a pref missing from this defaults bag would be saved by setPanelPref
      // but DROPPED here on the next load — add new prefs above, not just at
      // the write site).
      for (const key of Object.keys(panelPrefDefaults)) {
        if (typeof parsed[key] === typeof panelPrefDefaults[key]) panelPrefs[key] = parsed[key];
      }
    }
  } catch { /* corrupted prefs -> defaults */ }
}

export function getPanelPref(name) {
  return panelPrefs[name];
}

export function setPanelPref(name, value) {
  panelPrefs[name] = typeof panelPrefDefaults[name] === 'boolean' ? !!value : value;
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(panelPrefs)); } catch { /* storage unavailable */ }
}

/**
 * Take a pref another tab changed (its 'storage' event) into this tab's copy,
 * without writing: this tab writes all its prefs whenever it saves one, so a
 * stale copy would undo the other tab's choice.
 */
export function syncPanelPref(name, value) {
  panelPrefs[name] = typeof panelPrefDefaults[name] === 'boolean' ? !!value : value;
}

/** @type {Map<string, PanelWindow>} */
const panels = new Map();
const activeDockGestures = new Map();
// Transient panels are not written to localStorage, but an auto-docked one
// can be removed and re-registered during the same compact/large cycle.
const removedPanelLayouts = new Map();
let dockEl = null;
// Hidden holder for feature-store windows removed from the sidebar
// (featureStore.js, see shelvePanel). Unlike closePanel, which detaches the
// element, a store window stays IN the document here: its builders and the
// many modules that reach their controls by getElementById keep working
// whether or not the user has the window in the sidebar.
let shelfEl = null;
// Store windows that registered docked without a remembered slot; placed at
// their default order once every window is registered (see registerPanel).
const pendingDefaultSlot = new Set();
// Windows that have held a main-dock slot this session. A store window
// re-added without one takes its default place (dockStorePanel), not the end.
const hadDockSlot = new WeakSet();
let stored = { dockOrder: [], panels: {}, rightDock: defaultSideDockLayout() };
let revealed = false; // set once a structure is loaded (feature panels unhide)
let saveTimer = 0;
let dockOccupies = false; // side panel currently takes layout space
let lastUiWidth = 0; // last known #ui width (it measures 0 while hidden)
let rightReservePx = 0; // width reserved on the right (e.g. the EOS split pane)
let bottomReservePx = 0; // height reserved at the bottom (e.g. the split pane docked to the bottom)
let compactViewport = false; // a phone-sized screen (see isPhoneScreen)
let panelSystemReady = false;

const hooks = {
  beforeExpand(panel) {
    if (panel.def.hiddenUntilStructure && !revealed) {
      panel.wantExpanded = true;
      return false;
    }
    if (panel.def.lifecycle === 'rebuild') {
      if (revealed) buildContent(panel);
    } else if (!panel.built) {
      // Persistent windows registered closed defer their first build to here.
      buildContent(panel);
    }
    return true;
  },
  // The ≡ menu's Position section: move a window to one of its three homes,
  // or back to its per-panel defaults (the old ⌂ button).
  positionPanel(panel, mode, { auto = false, restorePos = null } = {}) {
    // Only an explicit Float is refused on a compact viewport. 'default' stays
    // available there: applyPanelDefaults docks a float-by-default panel
    // instead, which is the placement the compact viewport would have given it
    // anyway — suppressing the item left those panels with no way back.
    if (mode === 'float' && !canFloatPanels()) return;
    if (!auto) clearAutoDocked(panel);
    if (mode === 'default') {
      applyPanelDefaults(panel);
    } else if (mode === 'float') {
      if (panel.docked && canFloatPanels()) {
        floatPanel(panel, restorePos, {
          preserveFloatPos: !!restorePos,
          preserveRedockSlot: !!restorePos,
          user: !auto,
        });
      }
    } else if (mode === 'left') {
      if (panel.dock !== 'left') {
        if (panel.dock === 'right') sideUndockPanel(panel);
        redockPanel(panel); // restores the slot it last occupied
      }
    } else if (mode === 'right') {
      if (panel.dock !== 'right') {
        // Leaving the main dock: remember the slot (same as floatPanel does)
        // so a later "Main dock" returns the window to where it sat.
        if (panel.dock === 'left') {
          const siblings = dockedPanels();
          const idx = siblings.indexOf(panel);
          const after = idx >= 0 ? siblings[idx + 1] : null;
          panel.redockBeforeId = after ? after.id : null;
          panel.redockRemembered = true;
        }
        sideDockPanel(panel, { front: true, expand: true });
        setSideDockCollapsed(false);
        resequenceSortKeys();
      }
    }
    refreshCompactFloatingPanels(); // dock occupancy may have changed
    scheduleSave();
  },
  onClose(panel) {
    if (panel.def.onClose) panel.def.onClose(panel);
    // closeMode:'hide' windows (EOS, Energy Landscape, ...) close to a
    // detached-but-registered state and can be reopened; the default keeps
    // the old behavior of fully unregistering (MD monitor, histogram, ...).
    if (panel.def.closeMode === 'hide') closePanel(panel.id);
    else removePanel(panel.id);
  },
  onLayoutChange: scheduleSave,
  // The ≡ menu's "Remove from sidebar" for feature-store windows.
  storeMenuItem(panel) {
    if (!isStoreFeature(panel.def)) return null;
    return { label: 'Remove from sidebar', onSelect: () => removeStoreFeature(panel.id) };
  },
  // A compact panel's icon<->toolbar height change moves anything stacked
  // below it; re-derive the stack the same frame.
  onCompactResize(panel) {
    if (panel.compact) applyCompactPositions();
  },
  beginDockReorder,
  wantsDockDrop,
  dockAtPointer,
  wantsSideDockDrop,
  sideDockAtPointer,
  updateSideDockHint,
  getPref: getPanelPref,
  canFloat: canFloatPanels,
  onUserMutation: clearAutoDocked,
};

/** Normalize a stored/default dock value to 'left' | 'right' | false. */
function normalizeDock(v, fallback = 'left') {
  if (v === 'right' || v === 'left') return v;
  if (v === false) return false;
  return fallback;
}

/** A panel definition's default dock. `defaults.dock` ('left'|'right'|false)
 *  is canonical; the legacy boolean `defaults.docked` is still honored for
 *  defs registered outside defaultPanels.js (MD monitor, histogram, ...). */
function defaultDockOf(def) {
  const d = def.defaults || {};
  if (d.dock !== undefined) return normalizeDock(d.dock);
  return d.docked !== false ? 'left' : false;
}

/**
 * Restore one panel's default placement: docked/floating state, dock slot or
 * floating anchor, and title-bar (strip) state. The body's collapsed state is
 * left as the user has it, UNLESS `resetCollapsed` is set (used by "Reset
 * UI"): a panel whose default is a collapsed title bar (e.g. Atomistic,
 * Files) combined with a body the user had folded shrinks to an unlabeled
 * 3px strip with no visible content or title — indistinguishable from the
 * panel being gone. A full reset restores the body's default open/closed
 * state too, so every panel stays discoverable.
 */
function applyPanelDefaults(panel, { resetCollapsed = false } = {}) {
  const defaults = panel.def.defaults || {};
  const dock = defaultDockOf(panel.def);
  panel.closed = false;
  // Leaving the side dock (≡ ▸ Default on a side-docked window whose home is
  // elsewhere): detach from the pane first, or its tab is left behind in an
  // otherwise empty side dock. (floatPanel does this itself; the main-dock
  // path did not.)
  if (panel.dock === 'right' && dock !== 'right') sideUndockPanel(panel);
  if (dock === 'right') {
    sideDockPanel(panel, { front: true, expand: false });
    // Show the dock on a desktop reset. On a phone the side dock is the
    // Structure sheet's compact home and must stay DOWN — the right-dock panels
    // reset here are closed-by-default anyway, so un-collapsing would only lift
    // the sheet over the scene (registration never does this).
    if (!compactViewport) setSideDockCollapsed(false);
  } else if (dock === 'left') {
    dockPanelAtDefaultOrder(panel);
  } else if (compactViewport && compactHomeOf(panel)) {
    // Marked auto so growing back to a desktop floats it again — same as the
    // breakpoint reconcile and the initial registration do.
    panel.autoDocked = true;
    sideHomePanel(panel);
  } else if (compactViewport && !isMobileExempt(panel)) {
    panel.autoDocked = true;
    panel.floatPos = null;
    positionPanelForDock(panel);
  } else {
    floatPanel(panel, clampPos({ ...(defaults.anchor || { left: 40, top: 40 }) }));
  }
  const barCollapsed = defaults.barCollapsed !== undefined
    ? !!defaults.barCollapsed
    : dock === false;
  if (barCollapsed) panel.collapseBar();
  else panel.expandBar();

  if (resetCollapsed) {
    // Same convention registerPanel uses: collapsed by default unless the
    // panel explicitly opts out with `collapsed: false`. Side-docked
    // windows are always expanded while docked.
    if (dock !== 'right' && defaults.collapsed !== false) panel.collapse();
    else panel.expand();
  }
}

/** Insert a panel into the dock at the slot its DEFAULT order dictates,
 *  relative to the other docked panels' default orders. */
function dockPanelAtDefaultOrder(panel) {
  const orderOf = (p) => (p.def.defaults && p.def.defaults.order) || 0;
  let before = null;
  for (const sib of dockedPanels()) {
    if (sib === panel) continue;
    if (orderOf(panel) < orderOf(sib)) { before = sib.el; break; }
  }
  dockEl.insertBefore(panel.el, before);
  panel.markDocked();
  hadDockSlot.add(panel);
  resequenceSortKeys();
  scheduleSave();
}

/** Restore every window to its defaults and forget the remembered layout. */
// Reset UI deliberately keeps most panelPrefs (layout conveniences that should
// survive it), but a few settings — e.g. the Camera rotate/pan speed — read to
// users as ordinary settings they expect Reset UI to restore. Owners register a
// callback here instead of PanelManager reaching into their modules.
const panelsResetHooks = [];
export function onPanelsReset(fn) {
  if (typeof fn === 'function') panelsResetHooks.push(fn);
}

export function resetAllPanels() {
  stored = { dockOrder: [], panels: {}, rightDock: defaultSideDockLayout() };
  removedPanelLayouts.clear();
  resetSideDockLayout();
  // Reset in default-order sequence so each dock insertion lands correctly.
  const all = [...panels.values()].sort(
    (a, b) => ((a.def.defaults?.order) || 0) - ((b.def.defaults?.order) || 0));
  for (const panel of all) clearAutoDocked(panel);
  for (const panel of all) applyPanelDefaults(panel, { resetCollapsed: true });
  // Windows whose default state is closed (EOS, Energy Landscape, ...) end
  // detached again — after placement, so their remembered dock is the default.
  // Store windows keep the user's feature selection: Reset UI restores where
  // windows sit, not which features are in the sidebar.
  for (const panel of all) {
    if (isStoreFeature(panel.def)) {
      if (!isStoreFeatureEnabled(panel.def)) shelvePanel(panel);
    } else if (panel.def.defaults?.closed) {
      closePanel(panel.id);
    }
  }
  refreshCompactFloatingPanels();
  for (const fn of panelsResetHooks) {
    try { fn(); } catch (e) { console.warn('panels reset hook failed', e); }
  }
  saveLayout();
}

export function initPanelSystem() {
  dockEl = document.getElementById('dock');
  shelfEl = document.createElement('div');
  shelfEl.id = 'cvPanelShelf';
  shelfEl.hidden = true;
  document.body.appendChild(shelfEl);
  loadStoredLayout();
  loadPanelPrefs();
  compactViewport = isPhoneScreen();
  applyPhoneScreenClass();
  // The screen's short edge only changes with orientation, so a plain resize
  // listener suffices — and on a desktop the screen never crosses the threshold
  // however the window is dragged, so the guard makes this a no-op there.
  window.addEventListener('resize', reevaluatePhoneScreen);

  // The side dock never imports the manager (acyclic layering): everything
  // it needs from the registry/persistence side is handed over here.
  initSideDock({
    resolvePanel: (id) => panels.get(id) || null,
    getPref: getPanelPref,
    onLayoutChange: scheduleSave,
    setRightReserve,
    setBottomReserve,
    floatPanelForDrag: (panel, pos) => floatPanel(panel, pos, { noDockShift: true, user: true }),
    hasCompactLauncher: (panel) => compactLaunchers.has(panel.id),
  });
  applySideDockLayout(stored.rightDock);

  // Floating windows react to the layout changing around them through one
  // derivation (see updateFloatPlacements): windows in the dock's column are
  // displaced right while it occupies space, and every window is kept
  // reachable in the viewport — both reversibly, returning to the inherent
  // position (floatPos) when the dock hides or the browser window grows back.
  dockOccupies = dockOccupiesSpace();
  measureUiWidth();
  const observer = new MutationObserver(() => {
    const wasOccupying = dockOccupies;
    updateFloatPlacements(); // general repositioning: always runs, both directions
    // Only the dock APPEARING can crowd Measure/View enough to justify auto-
    // compacting. The dock disappearing only grows the scene; popping the
    // toolbars back open then reads as an unwanted surprise (hiding the dock is
    // often done to reduce clutter, e.g. before a screenshot).
    if (!wasOccupying && dockOccupies) refreshCompactFloatingPanels();
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const ui = document.getElementById('ui');
  if (ui) observer.observe(ui, { attributes: true, attributeFilter: ['class'] });
  let resizePending = false;
  window.addEventListener('resize', () => {
    if (resizePending) return;
    resizePending = true;
    // A real window resize is symmetric — recheck compaction both directions.
    requestAnimationFrame(() => {
      resizePending = false;
      // The scene edge a compact-capable panel's cached reach was measured
      // against can itself have moved — see sceneReach()'s docstring.
      invalidateSceneReachCache();
      updateFloatPlacements();
      refreshCompactFloatingPanels();
    });
  });
}

/** Finish the synchronous default registration pass. This single reconcile
 * restores all stale large-screen autoDocked entries only after every stored
 * dock index has been inserted; it also handles a page loaded below compact.
 * Later registrations while compact are treated as newly opened windows and
 * are docked without the autoDocked marker. */
export function finishPanelRegistration() {
  panelSystemReady = true;
  for (const panel of pendingDefaultSlot) {
    if (panel.dock === 'left' && panel.el.parentElement === dockEl) dockPanelAtDefaultOrder(panel);
  }
  pendingDefaultSlot.clear();
  reconcileCompactViewport();
}

function canFloatPanels() {
  return !compactViewport;
}

function isMobileExempt(panel) {
  return MOBILE_EXEMPT_IDS.has(panel.id);
}

/** A window whose def declares a compact home: below the breakpoint it leaves
 *  the floating layer for the side dock and is raised by its own launcher icon
 *  (see the compact-home section further down). */
function compactHomeOf(panel) {
  return panel.def.compactHome || null;
}

function clearAutoDocked(panel) {
  if (!panel.autoDocked) return;
  panel.autoDocked = false;
  scheduleSave();
}

/** Use the same Main-dock action as the Position menu. Automatic entry is
 *  iterated in panel Map order, i.e. existing registration order. */
function positionPanelForDock(panel) {
  hooks.positionPanel(panel, 'left', { auto: true });
}

function restoreAutoDockedPanel(panel) {
  if (!panel.autoDocked) return;
  if (panel.closed) {
    panel.dock = false;
    panel.dockShifted = false;
  } else if (panel.dock !== false && panel.floatPos) {
    // 'right' as well as 'left': a compact-home window sits in the side dock
    // while small, and floats again exactly where it was on a large screen.
    hooks.positionPanel(panel, 'float', { auto: true, restorePos: panel.floatPos });
  }
  panel.autoDocked = false;
}

/** Mirror the phone/compact state onto <body> for the chrome that only CSS
 *  owns — the About and keyboard-shortcut triggers, which have no room beside
 *  the theme switch on a phone. */
function applyPhoneScreenClass() {
  document.body.classList.toggle('cv-phone-screen', compactViewport);
}

/** Re-derive the phone/compact state and reconcile if it flipped. Shared by the
 *  resize listener and the test override seam. */
function reevaluatePhoneScreen() {
  const now = isPhoneScreen();
  if (now === compactViewport) return;
  compactViewport = now;
  applyPhoneScreenClass();
  for (const panel of panels.values()) panel.closeMenu();
  if (panelSystemReady) reconcileCompactViewport();
}

/** Pin phone detection: true/false forces the answer, null restores the real
 *  screen check. The headless browser reports screen==viewport and can't
 *  emulate a hand-held, so the mobile browser tests use this to enter/leave the
 *  compact workflow while sizing the viewport for the layout space they need. */
export function setPhoneScreenOverride(value) {
  phoneScreenOverride = value === null ? null : !!value;
  try {
    if (phoneScreenOverride === null) sessionStorage.removeItem(PHONE_OVERRIDE_KEY);
    else sessionStorage.setItem(PHONE_OVERRIDE_KEY, phoneScreenOverride ? '1' : '0');
  } catch { /* storage unavailable */ }
  reevaluatePhoneScreen();
}

/** True while the phone/compact workflow is active (a phone-sized screen, see
 *  isPhoneScreen). Read by panels that default differently on a phone. */
export function isCompactViewport() {
  return compactViewport;
}

/** Visual ▸ "Icon-only toolbars": fold the Measure/View toolbars to icons at
 *  any window size (the phone bottom-sheet workflow stays screen-gated). */
export function setForcedIconMode(on) {
  setPanelPref('forceCompactIcons', on);
  refreshCompactFloatingPanels();
}

function reconcileCompactViewport() {
  // A breakpoint change can arrive while a title-bar gesture still owns
  // pointer capture. Abort it before any panel is reparented; cancellation
  // deliberately does not capture or persist the in-progress CSS position.
  for (const panel of panels.values()) {
    activeDockGestures.get(panel)?.();
    panel.cancelActiveGesture();
  }
  if (compactViewport) {
    for (const panel of panels.values()) {
      if (panel.closed || panel.docked) continue;
      if (compactHomeOf(panel)) {
        panel.autoDocked = true;
        sideHomePanel(panel);
      } else if (!isMobileExempt(panel)) {
        panel.autoDocked = true;
        positionPanelForDock(panel);
      }
    }
  } else {
    for (const panel of panels.values()) {
      restoreAutoDockedPanel(panel);
    }
  }
  refreshCompactFloatingPanels();
  scheduleSave();
}

export function getPanel(id) {
  return panels.get(id) || null;
}

export function isPanelActive(id) {
  const p = panels.get(id);
  return !!p && p.built && p.isExpanded();
}

export function registerPanel(def) {
  const existing = panels.get(def.id);
  if (existing) return existing;

  const panel = new PanelWindow(def, hooks);
  panels.set(def.id, panel);

  const persisted = def.persist === false
    ? (removedPanelLayouts.get(def.id) || null)
    : stored.panels[def.id];
  removedPanelLayouts.delete(def.id);
  const defaults = def.defaults || {};
  const dock = persisted ? normalizeDock(persisted.dock, defaultDockOf(def)) : defaultDockOf(def);
  // A feature-store window's presence is the store's call (featureStore.js),
  // not the layout's: removed from the sidebar, it registers on the shelf.
  const shelved = isStoreFeature(def) && !isStoreFeatureEnabled(def);
  const closed = isStoreFeature(def)
    ? shelved
    : (persisted ? !!persisted.closed : !!defaults.closed);
  // Side-docked windows are always expanded while docked (the tab is the
  // only per-window chrome there); otherwise remembered/default state.
  const collapsed = dock === 'right'
    ? false
    : (persisted ? !!persisted.collapsed : defaults.collapsed !== false);
  // The remembered position is taken verbatim (a layout saved on a larger
  // screen must survive a session in a small window); floatPanel derives an
  // on-screen placement from it without modifying it.
  panel.floatPos = sanitizePos(persisted && persisted.pos)
    || sanitizePos(defaults.anchor) || { left: 40, top: 40 };
  panel.autoDocked = !isMobileExempt(panel) && !!persisted?.autoDocked;
  const compactStoredFloating = compactViewport && !isMobileExempt(panel)
    && !!persisted && persisted.dock === false;
  if (compactStoredFloating) panel.autoDocked = true;
  panel.sortKey = dockSortKey(def);

  const waitsForStructure = def.hiddenUntilStructure && !revealed;
  if (waitsForStructure) panel.el.hidden = true;

  // Title-bar strip state: remembered, or per-panel default; floating-by-
  // default windows start with the bar shrunk unless the default says
  // otherwise.
  const barCollapsed = persisted
    ? !!persisted.bar
    : (defaults.barCollapsed !== undefined ? !!defaults.barCollapsed : dock === false);
  if (barCollapsed) panel.collapseBar();

  if (closed) {
    // Registered but detached (closeMode:'hide' windows, e.g. EOS): `dock`
    // remembers where openPanel should attach it; content build is deferred.
    // A store window removed from the sidebar waits on the shelf instead,
    // still in the document, and builds like an open one (see shelfEl).
    panel.closed = true;
    panel.dock = dock;
    if (shelved) shelfEl.appendChild(panel.el);
  } else if (compactViewport && compactHomeOf(panel)) {
    // Ahead of the dock branches: the compact home also owns which edge the
    // dock hugs, which a plain 'right' restore would not re-apply.
    // Placed by the breakpoint, not by the user, unless the window was already
    // remembered as side-docked — the marker is what floats it again on a
    // large screen, and a fresh compact load has no persisted entry to carry.
    if (dock !== 'right') panel.autoDocked = true;
    sideHomePanel(panel);
  } else if (dock === 'right') {
    sideDockPanel(panel, {
      beforeEl: sideDockBeforeFromStoredOrder(def.id),
      front: stored.rightDock.front === def.id,
      expand: false,
    });
  } else if (dock === 'left') {
    // A panel remembered as docked but with no remembered slot (e.g. an MD
    // monitor docked in a past run) goes to the top, like the dock button.
    // One remembered as closed never had a slot to lose — a store window
    // added back to the sidebar before the next layout save — and takes its
    // default place once every window has registered (finishPanelRegistration).
    const slotless = !!persisted && !stored.dockOrder.includes(def.id);
    dockPanel(panel, slotless && !persisted.closed);
    if (slotless && persisted.closed && isStoreFeature(def)) pendingDefaultSlot.add(panel);
  } else if (compactViewport && !isMobileExempt(panel)) {
    // A newly registered floating-definition panel must never pass through a
    // real floating state on compact screens. Set the logical state first,
    // then invoke the same Main-dock action used by the Position menu.
    panel.dock = false;
    if (!persisted) panel.floatPos = null;
    positionPanelForDock(panel);
  } else {
    floatPanel(panel, panel.floatPos);
  }

  // During the synchronous default registration pass, leave stale markers in
  // place until finishPanelRegistration(). Restoring one panel here would
  // resequence the already-built dock before later registrations compare their
  // persisted sort keys. Dynamic registrations after the pass can reconcile
  // immediately because no stored registration indices remain to protect.
  if (!compactViewport && panelSystemReady) restoreAutoDockedPanel(panel);

  // Build persistent content only after the panel is attached: builders
  // resolve their target container by id (document.getElementById), which
  // fails on a detached panel body.
  // A shelved window that waits for the first structure (Visual removed from
  // the sidebar) defers to its first open, as revealFeaturePanels does — also
  // when it registers after that structure (a first start draws the
  // structure before the windows, core/crystal-viewer.js).
  const buildNow = !closed || (shelved && !def.hiddenUntilStructure);
  if (def.lifecycle !== 'rebuild' && buildNow && !waitsForStructure) buildContent(panel);

  if (!closed && !collapsed && panel.collapsed) {
    if (waitsForStructure) panel.wantExpanded = true;
    else panel.expand();
  }
  // Once a compact-capable panel is attached, re-check crowding immediately so
  // Measure/View compact as soon as both exist, not only on the next resize.
  if (def.compactIcon || def.compactHome) refreshCompactFloatingPanels();
  return panel;
}

/**
 * Apply one panel's current availability, dock-aware. The single source of
 * truth for the "structure gained/lost this feature" transition, shared by
 * refreshActivePanels (structure switch) and refreshPanelAvailability (URL
 * load, live-plot start, overlay sync) so a panel can never end up in the
 * half-state that used to require a UI reset.
 *
 * Order matters: setAvailable(avail) runs FIRST, because reopening a
 * side-docked panel goes through openPanel -> expand(), and expand() bails
 * while the panel is still flagged unavailable — so it would re-dock as an
 * empty, unbuilt tab. Greying/un-greying before the open/close reconciliation
 * makes expand() actually build the content.
 *
 * An unavailable side-docked window would otherwise be a greyed tab over a
 * live body — close it out of the dock and flag the close (_closedForUnavailable)
 * so it reopens side-docked, and rebuilds, the moment its feature returns.
 * A window elsewhere (main dock, floating) is collapsed by setAvailable(false);
 * open at the time, it is flagged (_collapsedForUnavailable) and opened again
 * when its feature returns. It used to stay collapsed: a look at a single
 * structure folded the Trajectory window away for good.
 */
function applyPanelAvailability(panel) {
  // Folding, closing and reopening a window for its feature is not a user
  // edit: it saves no layout (the saved layout keeps the user's own state, and
  // a row switch after Settings ▸ Clear local data writes nothing back).
  layoutSaveMuted += 1;
  try {
    return applyPanelAvailabilityNow(panel);
  } finally {
    layoutSaveMuted -= 1;
  }
}

function applyPanelAvailabilityNow(panel) {
  const avail = panel.def.available ? !!panel.def.available() : true;
  if (!avail && panel.available && !panel.collapsed && panel.dock !== 'right') {
    panel._collapsedForUnavailable = true;
  }
  panel.setAvailable(avail);
  if (!avail && panel.dock === 'right' && !panel.closed) {
    panel._closedForUnavailable = true;
    closePanel(panel.id);
  } else if (avail && panel._closedForUnavailable && panel.closed) {
    panel._closedForUnavailable = false;
    openPanel(panel.id); // available now true -> expand() builds the content
  } else if (avail && panel._collapsedForUnavailable) {
    panel._collapsedForUnavailable = false;
    if (!panel.closed && panel.dock !== 'right' && panel.collapsed) panel.expand();
  }
  return avail;
}

// Called after every availability re-sync (structure switch, data load) —
// the feature store's button re-derives its "suggested for this structure"
// count from it without the manager knowing about the button.
const availabilityHooks = [];
export function onPanelAvailabilityRefreshed(fn) {
  if (typeof fn === 'function') availabilityHooks.push(fn);
}
function notifyAvailabilityRefreshed() {
  for (const fn of availabilityHooks) {
    try { fn(); } catch (e) { console.warn('panel availability hook failed', e); }
  }
}

/**
 * Re-sync panels to a newly selected structure: rebuild the content of built
 * 'rebuild' panels (expanded ones immediately, collapsed ones lazily) and
 * re-evaluate every panel's availability. Replaces the old per-row
 * updateControlSpinForcePanel() re-sync.
 */
export function refreshActivePanels() {
  for (const panel of panels.values()) {
    // Built just now (reopened as its feature returned): already for this
    // structure, not built twice.
    const wasBuilt = panel.built;
    const avail = applyPanelAvailability(panel);
    if (panel.def.lifecycle === 'rebuild' && panel.built && wasBuilt) {
      if (!avail) {
        panel.collapse();
        destroyContent(panel);
      } else if (panel.isExpanded()) {
        destroyContent(panel);
        buildContent(panel);
      } else {
        panel.stale = true;
      }
    }
  }
  notifyAvailabilityRefreshed();
}

/**
 * Called once the first structure is loaded: unhide the feature panels
 * (replaces the old structureControls2 display gating) and expand any panel
 * whose persisted state was "expanded".
 */
export function revealFeaturePanels() {
  revealed = true;
  for (const panel of panels.values()) {
    if (panel.def.hiddenUntilStructure) panel.el.hidden = false;
  }
  // Newly unhidden windows become measurable only now: derive their on-screen
  // placement (viewport clamp) before any wantExpanded expansion below
  // decides its grow-upward anchoring from the applied position.
  updateFloatPlacements();
  // Side-docked feature windows became visible -> show the pane chrome/tabs,
  // and a compact-home window that was hidden until now gets its launcher.
  refreshSideDock();
  refreshCompactFloatingPanels();
  for (const panel of panels.values()) {
    // Persistent content is built once the window is in the dock
    // (registerPanel); one that waited for this first structure is built now,
    // folded or not — other code reads its controls (Visual's camera speed,
    // render pipeline). A closed one (Visual removed from the sidebar) keeps
    // deferring to its first open, as before.
    if (panel.def.hiddenUntilStructure && panel.def.lifecycle !== 'rebuild' && !panel.built && !panel.closed) {
      buildContent(panel);
    }
    if (panel.wantExpanded && !panel.closed) {
      panel.wantExpanded = false;
      panel.expand();
    }
  }
  refreshActivePanels();
}

/**
 * Open a registered window: re-attach it if it was closed (closeMode:'hide'),
 * then bring it into view — a side-docked window becomes the front tab (and
 * the side dock un-collapses); others expand in place. The Features window's
 * EOS / Energy Landscape rows drive this. `expand: false` only re-attaches
 * (the feature store adding several windows at once); a side-docked window
 * is always expanded regardless.
 */
export function openPanel(id, { expand = true } = {}) {
  const panel = panels.get(id);
  if (!panel) return;
  // Opening a store window puts it (back) in the sidebar, whoever asks: the
  // store, the search palette, a shortcut, or the app surfacing it for data
  // that just loaded (a field, phonopy output, a live MD run).
  if (isStoreFeature(panel.def)) setStoreFeatureEnabled(panel.def, true);
  const wasClosed = panel.closed;
  panel.closed = false;
  // A manual open clears the auto-close flag so a later user-initiated close
  // isn't mistaken for an availability close and auto-reopened.
  panel._closedForUnavailable = false;
  panel._collapsedForUnavailable = false;
  if (revealed || !panel.def.hiddenUntilStructure) panel.el.hidden = false;
  if (panel.dock === 'right') {
    sideDockPanel(panel, { front: true, expand: false });
    setSideDockCollapsed(false);
  } else if (!isAttached(panel)) {
    if (panel.dock === 'left') {
      if (isStoreFeature(panel.def)) dockStorePanel(panel);
      else dockPanel(panel);
    }
    else if (compactViewport && compactHomeOf(panel)) sideHomePanel(panel);
    else if (compactViewport && !isMobileExempt(panel)) {
      if (!panel.autoDocked) panel.floatPos = null;
      positionPanelForDock(panel);
    } else floatPanel(panel, panel.floatPos);
  }
  if (expand || panel.dock === 'right') {
    panel.expandBar();
    panel.expand(); // builds deferred content via beforeExpand
  }
  if (wasClosed && panel.def.onOpened) panel.def.onOpened(panel);
  refreshCompactFloatingPanels();
  scheduleSave();
}

/**
 * Close (hide) a window without unregistering it: the element is detached,
 * content stays built, and panel.dock remembers where it lived so openPanel
 * restores it there. Fires def.onClosed (used to sync the Features toggles).
 */
export function closePanel(id) {
  const panel = panels.get(id);
  if (!panel || panel.closed) return;
  panel.cancelActiveGesture();
  if (panel.dock === 'right') sideUndockPanel(panel);
  else if (panel.el.isConnected) panel.el.remove();
  panel.closed = true;
  if (panel.def.onClosed) panel.def.onClosed(panel);
  refreshCompactFloatingPanels();
  scheduleSave();
}

/** Is the window on screen somewhere (main dock, side dock, floating) — not
 *  detached and not waiting on the store shelf? */
function isAttached(panel) {
  return panel.el.isConnected && panel.el.parentElement !== shelfEl;
}

/** Close a store window onto the shelf (out of the sidebar, still in the
 *  document). An already-closed one — e.g. closed out of the side dock while
 *  its feature was unavailable — is moved there too. */
function shelvePanel(panel) {
  closePanel(panel.id);
  if (!panel.el.isConnected) shelfEl.appendChild(panel.el);
}

// ---- feature store ----------------------------------------------------------
//
// The store's choices live in featureStore.js; these are the window-side
// actions. Adding is openPanel (which records the choice); removing records
// it and closes the window onto the shelf.

/** Put a store window in the sidebar; `expand: false` adds it folded. */
export function addStoreFeature(id, { expand = true } = {}) {
  openPanel(id, { expand });
}

/** Take a store window out of the sidebar (back to the store). */
export function removeStoreFeature(id) {
  const panel = panels.get(id);
  if (!panel || !isStoreFeature(panel.def)) return;
  setStoreFeatureEnabled(panel.def, false);
  // An availability close (side dock, feature gone) would otherwise reopen
  // the window the moment its feature returns.
  panel._closedForUnavailable = false;
  panel._collapsedForUnavailable = false;
  // Shelved collapsed, so a structure switch only marks its content stale
  // (refreshActivePanels) and re-adding it rebuilds through expand().
  if (panel.dock !== 'right') panel.collapse();
  shelvePanel(panel);
}

/** Is this window in the sidebar? True for every window the store doesn't
 *  manage; false for unknown ids. */
export function isPanelInSidebar(id) {
  const panel = panels.get(id);
  if (!panel) return false;
  return !isStoreFeature(panel.def) || isStoreFeatureEnabled(panel.def);
}

/** Every registered window, in registration order, for the search palette:
 *  its plain-text title, search keywords, and store/sidebar/availability
 *  state. Untitled windows are left out. */
export function listPanels() {
  const out = [];
  for (const p of panels.values()) {
    const title = String(p.def.title || '').replace(/<[^>]*>/g, '').trim();
    if (!title) continue;
    out.push({
      id: p.id,
      title,
      keywords: Array.isArray(p.def.keywords) ? p.def.keywords : [],
      store: isStoreFeature(p.def) ? (p.def.store.category || 'Other') : null,
      inSidebar: !isStoreFeature(p.def) || isStoreFeatureEnabled(p.def),
      available: p.available,
      closed: p.closed,
    });
  }
  return out;
}

/** The store's windows in their default dock order, for the store popup and
 *  the search palette. `available` is the window's live availability (data
 *  present, master toggle on); `suggested` is the store's own data hint. */
export function listStoreFeatures() {
  return [...panels.values()]
    .filter((p) => isStoreFeature(p.def))
    .sort((a, b) => ((a.def.defaults?.order) || 0) - ((b.def.defaults?.order) || 0))
    .map((p) => {
      let suggested = false;
      try { suggested = !!p.def.store.suggest?.(); } catch { /* no data yet */ }
      return {
        id: p.id,
        title: p.def.title || p.id,
        infoMd: p.def.infoMd || null,
        category: p.def.store.category || 'Other',
        blurb: p.def.store.blurb || '',
        essential: !!p.def.store.essential,
        inSidebar: isStoreFeatureEnabled(p.def),
        available: p.available,
        suggested,
      };
    });
}

/**
 * Fully remove a panel (content teardown + DOM + registry). Used for
 * transient windows (MD monitor, histogram, ...) and by the ✕ close button.
 */
export function removePanel(id) {
  const panel = panels.get(id);
  if (!panel) return;
  if (panel.autoDocked) {
    removedPanelLayouts.set(id, {
      dock: panel.dock,
      closed: panel.closed,
      collapsed: panel.collapsed,
      bar: panel.barCollapsed,
      pos: panel.floatPos,
      autoDocked: true,
    });
  }
  if (panel.dock === 'right' && !panel.closed) sideUndockPanel(panel);
  destroyContent(panel);
  panel.remove();
  panels.delete(id);
  compactLaunchers.get(id)?.remove();
  compactLaunchers.delete(id);
}

/**
 * Rebuild one panel's content in place (no-op if never built). Used when a
 * frame/step change invalidates a specific panel (e.g. the Cell panel's
 * lattice inputs) without re-syncing everything.
 */
export function rebuildPanel(id) {
  const panel = panels.get(id);
  if (!panel || !panel.built) return;
  destroyContent(panel);
  if (panel.isExpanded()) buildContent(panel);
  else panel.stale = true;
}

/** Re-evaluate available() for all panels without rebuilding structure content.
 *  Dock-aware (via applyPanelAvailability): a side-docked panel that loses its
 *  feature closes out of the dock and reopens when it returns, same as the
 *  structure-switch path — so URL load / live-plot start / overlay sync can't
 *  leave a panel stranded as a greyed or vanished tab. */
export function refreshPanelAvailability() {
  for (const panel of panels.values()) {
    if (panel.def.available) applyPanelAvailability(panel);
  }
  notifyAvailabilityRefreshed();
}

/**
 * Bring a panel fully into view: restore its title bar (if shrunk to the thin
 * handle) and expand its body. Called when a Features master toggle turns its
 * feature on, so the panel "reappears" instead of staying a greyed handle or a
 * collapsed bar. No-op if the panel is unavailable or not yet revealed.
 */
export function revealPanel(id) {
  const panel = panels.get(id);
  if (!panel || panel.closed || !panel.available || panel.el.hidden) return;
  panel.expandBar();
  panel.expand();
}

export function resetLayout() {
  try { localStorage.removeItem(LS_KEY); } catch { /* storage unavailable */ }
  stored = { dockOrder: [], panels: {}, rightDock: defaultSideDockLayout() };
}

export function saveLayout() {
  if (!dockEl) return;
  const data = {
    version: LAYOUT_VERSION,
    dockOrder: [],
    rightDock: defaultSideDockLayout(),
    panels: {},
  };
  for (const p of dockedPanels()) {
    if (p.def.persist !== false) data.dockOrder.push(p.id);
  }
  // Keep remembered dock positions of panels that are not currently
  // registered (e.g. a closed MD monitor), roughly at their old slot, so they
  // return there when re-created.
  for (const id of stored.dockOrder) {
    if (!panels.has(id) && !data.dockOrder.includes(id)) {
      const oldIdx = stored.dockOrder.indexOf(id);
      data.dockOrder.splice(Math.min(oldIdx, data.dockOrder.length), 0, id);
    }
  }
  const rd = getSideDockLayout();
  data.rightDock = {
    order: rd.order.filter((id) => panels.get(id)?.def.persist !== false),
    front: rd.front,
    // A borrowed edge/collapse is not the user's preference — persist what it
    // replaced, or one phone session would set the dock's shape for every
    // later desktop one.
    collapsed: borrowedDock ? borrowedDock.collapsed : rd.collapsed,
    fraction: rd.fraction,
    side: borrowedDock && rd.side === borrowedDock.toSide ? borrowedDock.side : rd.side,
  };
  for (const panel of panels.values()) {
    if (panel.def.persist === false) continue;
    // The inherent position is persisted verbatim (also for docked/closed
    // windows — it is where a pull-out/reopen returns them): dock
    // displacement and viewport clamping are derived at apply time
    // (updateFloatPlacements) and must never leak into the stored layout.
    data.panels[panel.id] = {
      dock: panel.dock,
      closed: panel.closed,
      // Folded only for a missing feature: saved as the user left it.
      collapsed: panel.collapsed && !panel._collapsedForUnavailable,
      bar: panel.barCollapsed,
      pos: panel.floatPos,
      autoDocked: !!panel.autoDocked,
    };
  }
  // Keep remembered entries of currently-unregistered panels.
  for (const [id, entry] of Object.entries(stored.panels)) {
    if (!(id in data.panels) && !panels.has(id)) data.panels[id] = entry;
  }
  // Refresh the in-memory snapshot so panels registered later in the session
  // (e.g. the MD monitor on its next run) resolve against the latest state.
  stored = { dockOrder: data.dockOrder, panels: data.panels, rightDock: data.rightDock };
  recordFeatureStore(); // never a layout without its featureStore record (featureStore.js)
  try { localStorage.setItem(LS_KEY, JSON.stringify(data)); } catch { /* storage unavailable */ }
}

// ---- content lifecycle ------------------------------------------------------

function buildContent(panel) {
  if (panel.built && !panel.stale) return;
  if (panel.built) destroyContent(panel);
  if (panel.def.buildContent) panel.def.buildContent(panel.body);
  panel.built = true;
  panel.stale = false;
}

function destroyContent(panel) {
  if (!panel.built) return;
  if (panel.def.onDestroyContent) panel.def.onDestroyContent();
  panel.body.innerHTML = '';
  panel.built = false;
}

// ---- dock / float -----------------------------------------------------------

/** Docked panels in current DOM order. */
function dockedPanels() {
  if (!dockEl) return [];
  return Array.from(dockEl.querySelectorAll(':scope > .cv-panel'))
    .map((el) => panels.get(/** @type {HTMLElement} */ (el).dataset.panelId))
    .filter(Boolean);
}

/**
 * Sort key for initial dock placement: panels found in the persisted
 * dockOrder keep that relative order (keys 0..n); unknown panels sort after
 * them by their default order.
 */
function dockSortKey(def) {
  const idx = stored.dockOrder.indexOf(def.id);
  if (idx >= 0) return idx;
  return 100000 + ((def.defaults && def.defaults.order) || 0);
}

/** Initial-registration dock insertion. Unlike the mutation paths (reorder
 *  drop, undock, dock-at-pointer) this must NOT resequence: panels register
 *  one by one carrying their stored-order sort keys, and resequencing the
 *  already-docked ones to DOM indices would make later stored keys compare
 *  against the wrong scale — a remembered dock order that differs from the
 *  registration order would not be restored. */
function dockPanel(panel, atTop = false) {
  let before = null;
  const siblings = dockedPanels().filter((sib) => sib !== panel);
  if (atTop) {
    before = siblings.length ? siblings[0].el : null;
    // The top slot means the smallest sort key, so panels still to register
    // sort consistently against this one.
    if (siblings.length) {
      panel.sortKey = Math.min(...siblings.map((sib) => sib.sortKey)) - 1;
    }
  } else {
    before = sortKeyBefore(panel);
  }
  dockEl.insertBefore(panel.el, before);
  panel.markDocked();
  hadDockSlot.add(panel);
  scheduleSave();
}

/** Main-dock placement for a store window joining the sidebar: back to the
 *  slot it held earlier this session, else its default place among the
 *  docked windows — a sort key from a remembered layout would otherwise put
 *  it below every remembered window, Settings included. */
function dockStorePanel(panel) {
  if (hadDockSlot.has(panel) || stored.dockOrder.includes(panel.id)) dockPanel(panel);
  else dockPanelAtDefaultOrder(panel);
}

/** The docked-sibling element this panel should be inserted before to honor
 *  its sort key (null → append at the end). */
function sortKeyBefore(panel) {
  for (const sib of dockedPanels()) {
    if (sib === panel) continue;
    if (panel.sortKey < sib.sortKey) return sib.el;
  }
  return null;
}

/**
 * Re-dock a floating panel into the slot it last occupied (remembered on
 * undock). If the panel it sat above is gone, fall back to sort-key order.
 */
function redockPanel(panel) {
  let before;
  if (panel.redockRemembered) {
    if (panel.redockBeforeId === null) {
      before = null; // was the last docked panel
    } else {
      const anchor = panels.get(panel.redockBeforeId);
      before = (anchor && anchor.docked && anchor.el.parentElement === dockEl)
        ? anchor.el
        : sortKeyBefore(panel);
    }
  } else {
    before = sortKeyBefore(panel);
  }
  dockEl.insertBefore(panel.el, before);
  panel.markDocked();
  hadDockSlot.add(panel);
  resequenceSortKeys();
  scheduleSave();
}

/** Is a floating title-bar drag currently over the visible side panel (and
 *  drag-into-dock enabled)? Queried by PanelWindow on every drag move. */
function wantsDockDrop(ev) {
  if (!panelPrefs.dragIntoDock || !dockEl || !dockOccupiesSpace()) return false;
  const ui = document.getElementById('ui');
  if (!ui) return false;
  const r = ui.getBoundingClientRect();
  return ev.clientX >= r.left && ev.clientX < r.right
      && ev.clientY >= r.top && ev.clientY <= r.bottom;
}

/**
 * Commit a drag-into-dock: insert the floating panel at the dock slot under
 * the pointer, then hand the still-active gesture to the reorder drag so the
 * user can keep positioning it. Caller (PanelWindow) has already torn down
 * its move listeners and released pointer capture.
 */
function dockAtPointer(panel, ev) {
  clearAutoDocked(panel);
  panel.floatPos = panel.captureFloatPosition(); // last float pos, before styles clear
  const pointerY = ev.clientY - dockEl.getBoundingClientRect().top;
  let before = null;
  for (const sib of dockedPanels()) {
    if (pointerY < sib.el.offsetTop + sib.el.offsetHeight / 2) { before = sib.el; break; }
  }
  dockEl.insertBefore(panel.el, before);
  panel.markDocked();
  hadDockSlot.add(panel);
  resequenceSortKeys();
  beginDockReorder(panel, ev); // re-captures the pointer, gesture continues
}

/** Commit a floating drag released over the side dock's drop zone: the
 *  window becomes the front tab (and the dock un-collapses if it was a
 *  closed-edge drop). */
function sideDockAtPointer(panel, ev) {
  clearAutoDocked(panel);
  panel.floatPos = panel.captureFloatPosition(); // last float pos, before styles clear
  // An EMPTY dock materializes on whichever edge the window was dropped at
  // (sideDockDropSideAt only ever reports the other edge while the dock has
  // no visible windows, so an occupied dock is never silently relocated).
  const side = ev ? sideDockDropSideAt(ev) : null;
  if (side) setSideDockSide(side);
  sideDockPanel(panel, { front: true, expand: true });
  setSideDockCollapsed(false);
  refreshCompactFloatingPanels();
}

/** The pane-body sibling a restored side-docked panel should be inserted
 *  before, honoring the persisted tab order (panels register one by one). */
function sideDockBeforeFromStoredOrder(id) {
  const order = stored.rightDock?.order || [];
  const idx = order.indexOf(id);
  if (idx < 0) return null;
  const body = document.getElementById('splitPaneBody');
  if (!body) return null;
  for (const el of body.querySelectorAll(':scope > .cv-panel')) {
    const sibIdx = order.indexOf(/** @type {HTMLElement} */ (el).dataset.panelId);
    if (sibIdx === -1 || sibIdx > idx) return el;
  }
  return null;
}

/** @param {{noDockShift?: boolean, preserveFloatPos?: boolean, preserveRedockSlot?: boolean, user?: boolean}} [opts]
 *  noDockShift skips displacement past the dock; preserveFloatPos is used by
 *  automatic restoration; user clears an automatic-dock marker. */
function floatPanel(panel, pos, opts = {}) {
  if (opts.user) clearAutoDocked(panel);
  // Leaving the side dock: detach from the pane (re-fronts/hides its chrome)
  // before the reparent below, so no stale tab is left behind.
  if (panel.dock === 'right') sideUndockPanel(panel);
  // Remember the main dock slot (the panel it sits above) so re-docking
  // restores it.
  if (panel.dock === 'left' && !opts.preserveRedockSlot) {
    const siblings = dockedPanels();
    const idx = siblings.indexOf(panel);
    const after = idx >= 0 ? siblings[idx + 1] : null;
    panel.redockBeforeId = after ? after.id : null;
    panel.redockRemembered = true;
  }
  if (!pos) {
    // Undocking: open near the panel's current on-screen spot so the
    // transition reads as "popping out", then remember it as the float pos.
    const rect = panel.el.getBoundingClientRect();
    pos = rect.width
      ? clampPos({ left: Math.round(rect.left) + 24, top: Math.round(rect.top) })
      : panel.floatPos;
  }
  if (!opts.preserveFloatPos) panel.floatPos = pos;
  // A window whose base position would be covered by the dock is displaced
  // just past its right edge (only as far as needed) while it occupies space.
  panel.dockShifted = !opts.noDockShift && dockOccupies
    && typeof pos.left === 'number' && pos.left < lastUiWidth + DOCK_GAP;
  document.body.appendChild(panel.el);
  panel.markFloating(pos);
  // Re-apply once the floating styles are in effect: the derived placement
  // (dock displacement + viewport clamp) measures the element's floated size.
  panel.applyFloatPosition(derivedFloatPos(panel));
  resequenceSortKeys();
  scheduleSave();
}

// ---- dock-visibility displacement of floating windows ------------------------

/** Does the side panel currently reserve layout space? (On mobile it slides
 *  OVER the canvas, so floating windows never need to make room for it.) */
function dockOccupiesSpace() {
  const ui = document.getElementById('ui');
  if (!ui) return false;
  // The compact rung (responsive.css) makes #ui `position: fixed` — an
  // off-canvas sheet that paints over the scene and never displaces floating
  // windows. Reading the computed position keeps this in step with the CSS
  // rung itself, rather than the phone check: a narrow DESKTOP window is past
  // that rung (dock overlaid) without being a phone (windows still float).
  if (getComputedStyle(ui).position === 'fixed') return false;
  return ui.getBoundingClientRect().width > 0;
}

function measureUiWidth() {
  const ui = document.getElementById('ui');
  const w = ui ? ui.getBoundingClientRect().width : 0;
  if (w > 0) lastUiWidth = w;
  return lastUiWidth;
}

/**
 * The single derivation from a window's inherent position (floatPos) to its
 * applied on-screen position: dock displacement first (a window in the
 * visible dock's column moves just past its right edge), then the viewport
 * clamp (title bar kept reachable). Pure — floatPos is never modified, so
 * hiding the dock or growing the browser window back restores the window
 * exactly.
 */
function derivedFloatPos(panel) {
  // Compact panels ignore floatPos and dock displacement entirely: they stack
  // in a fixed corner via compactAnchorFor. Split-view reserve still applies to
  // a right-anchored one so it clears the pane.
  if (panel.compact) {
    const anchor = compactAnchorFor(panel);
    if (anchor) {
      const pos = { ...anchor };
      if (rightReservePx > 0 && typeof pos.right === 'number') pos.right += rightReservePx;
      if (bottomReservePx > 0 && typeof pos.bottom === 'number') pos.bottom += bottomReservePx;
      return panel.clampToViewport(pos);
    }
  }
  const pos = { ...panel.floatPos };
  if (panel.dockShifted && dockOccupies && typeof pos.left === 'number') {
    pos.left = Math.max(pos.left, lastUiWidth + DOCK_GAP);
  }
  if (rightReservePx > 0 && typeof pos.right === 'number') {
    pos.right += rightReservePx;
  }
  if (bottomReservePx > 0 && typeof pos.bottom === 'number') {
    pos.bottom += bottomReservePx;
  }
  return panel.clampToViewport(pos);
}

/**
 * Reserve width on the right edge (e.g. the split view docked to the right)
 * so right-anchored floating windows (Structure info, ...) stay clear of it
 * instead of sliding underneath. Pure additive offset on top of the panel's
 * inherent floatPos — never mutates it, so it unwinds exactly when the
 * reservation drops to 0.
 */
export function setRightReserve(px) {
  rightReservePx = Math.max(0, px || 0);
  updateFloatPlacements();
  document.documentElement.style.setProperty('--compact-stack-bottom', `${compactStackBottomPx()}px`);
  // Both directions, unlike the dock-hide observer: dragging the split-view
  // separator is a live, continuous resize the user is performing right now
  // (same category as a window resize), not a discrete "hide this UI" toggle.
  // Gating it one-way would leave Measure/View stuck as icons after the pane
  // shrinks back until some unrelated resize came along.
  refreshCompactFloatingPanels();
}

/** Same as setRightReserve, but for the bottom edge (the split view docked
 *  to the bottom of the viewport) — keeps bottom-anchored floating windows
 *  (Structure info's default anchor is bottom-right, so both can apply) and
 *  the compact-icon stack clear of the pane. */
export function setBottomReserve(px) {
  bottomReservePx = Math.max(0, px || 0);
  updateFloatPlacements();
  document.documentElement.style.setProperty('--compact-stack-bottom', `${compactStackBottomPx()}px`);
  refreshCompactFloatingPanels();
}

/**
 * Re-derive every floating window's placement. Called when the side panel is
 * hidden/shown and when the browser window is resized. The dockShifted flag
 * is sticky: it is (re)decided only when the dock's occupancy actually
 * changes (and at float time), so a window the user deliberately parked over
 * the visible dock is not re-displaced by unrelated resizes.
 */
function updateFloatPlacements() {
  const occupies = dockOccupiesSpace();
  const occupancyChanged = occupies !== dockOccupies;
  if (occupies) measureUiWidth();
  dockOccupies = occupies;
  for (const panel of panels.values()) {
    if (panel.docked || panel.closed || panel.el.hidden || !panel.el.isConnected) continue;
    if (occupancyChanged) {
      panel.dockShifted = occupies && typeof panel.floatPos.left === 'number'
        && panel.floatPos.left < lastUiWidth + DOCK_GAP;
    }
    panel.applyFloatPosition(derivedFloatPos(panel));
  }
}

// ---- compact round-icon mode ------------------------------------------------

/** The 3D scene element's live rect — the ground truth for available width. */
function sceneRect() {
  const view = document.getElementById('view');
  return view ? view.getBoundingClientRect() : null;
}

/**
 * How far a compact-capable panel's expanded toolbar reaches in from the scene
 * edge it anchors near (right-anchored: from the scene's left edge inward;
 * left-anchored: from the scene's right edge inward). Measured once while the
 * panel is expanded and non-compact (its toolbar is fixed-size) and cached —
 * checked BEFORE the compact check below on purpose, so a panel that's
 * CURRENTLY compact still contributes its remembered (rather than a phantom
 * zero) reach to requiredSceneWidthForCompact(); without that, evaluating
 * while already compact would read as "plenty of room" and immediately
 * un-compact every panel in one shot, with nothing left to trigger a
 * follow-up re-check against the now-available real measurement — they'd
 * sit expanded (and, with more than one such panel, overlapping) until some
 * unrelated event happened to call this again.
 *
 * The cache is invalidated on real window resize (invalidateSceneReachCache,
 * called from the resize handler below) — the one event where the anchored
 * scene edge this reach is measured against can itself have moved, which a
 * permanent cache would otherwise miss forever.
 */
function sceneReach(panel) {
  if (panel._sceneReach != null) return panel._sceneReach;
  if (panel.compact) return 0; // not measurable mid-compact; retry once it isn't
  const scene = sceneRect();
  const rect = panel.el.getBoundingClientRect();
  if (!scene || !rect.width) return 0;
  const reach = typeof panel.floatPos?.left === 'number'
    ? rect.right - scene.left
    : scene.right - rect.left;
  panel._sceneReach = reach;
  return reach;
}

/** Force every compact-capable, currently-EXPANDED panel's reach to be
 *  re-measured on the next check — see sceneReach()'s docstring for why a
 *  permanent cache goes stale specifically across a real window resize.
 *
 *  Currently-compact panels are deliberately skipped: sceneReach() can't
 *  re-measure a compact panel's expanded footprint (it returns a phantom 0
 *  for it instead, by design), so nulling its cache here would just make the
 *  very next check read that phantom 0 as "no room needed" and mass-uncompact
 *  everything, which then re-measures large on the following resize tick and
 *  recompacts again — right at the threshold width, where resize events fire
 *  continuously while the window edge is dragged, that round-trip repeats
 *  every frame and shows up as flicker. Leaving a compact panel's last-known
 *  (expanded) reach cached instead keeps requiredSceneWidthForCompact()
 *  stable while it stays compact. */
function invalidateSceneReachCache() {
  for (const panel of panels.values()) {
    if (panel.compact) continue;
    panel._sceneReach = null;
  }
}

/** Scene width the two toolbars need before they crowd each other. */
function requiredSceneWidthForCompact() {
  let leftReach = 0;
  let rightReach = 0;
  for (const panel of panels.values()) {
    if (!panel.compactBtn || panel.docked) continue;
    if (typeof panel.floatPos?.left === 'number') leftReach = Math.max(leftReach, sceneReach(panel));
    else rightReach = Math.max(rightReach, sceneReach(panel));
  }
  return leftReach + rightReach + COMPACT_SAFETY_GAP_PX;
}

/** Re-evaluate whether the compact-capable floating panels should be icons. */
function refreshCompactFloatingPanels() {
  const scene = sceneRect();
  const available = scene ? scene.width : window.innerWidth;
  // Icons on a phone (compactViewport: the Structure window is behind its
  // launcher there, so the three scene windows fold and unfold together), when
  // forced, or when the scene is crowded. But NOT when the crowding is only the
  // dock's own sidebar footprint: dragging the window narrower would fold the
  // toolbars, then the dock collapses to its hamburger overlay at ~1024 (freeing
  // that width) and they pop back open, then fold again — a flip-flop across the
  // dock transition. Fold only once the dock has actually compressed to the
  // overlay, or a split-pane reserve is what's claiming the scene (the reserve
  // check keeps the legitimate "dock shown + a wide plot pane" fold intact).
  const crowded = available < requiredSceneWidthForCompact();
  const dockOnlyCrowd = crowded && dockOccupiesSpace()
    && rightReservePx === 0 && bottomReservePx === 0;
  const small = panelPrefs.forceCompactIcons
    || compactViewport || (crowded && !dockOnlyCrowd);
  for (const panel of panels.values()) {
    if (panel.compactBtn) panel.setCompact(small && !panel.docked);
  }
  applyCompactPositions();
  updateCompactLaunchers();
  releaseCompactHome();
}

/**
 * Resolve a compact panel's anchor: a fixed {left|right, top} for a stack head
 * (compactAnchor), or, for a follower (compactStackAfter), the head's anchor
 * pushed down by the previous panel's LIVE rendered height — recursively, so a
 * follower sits below whatever the panel above currently is (icon or unfolded).
 */
function compactAnchorFor(panel) {
  if (panel.def.compactAnchor) return panel.def.compactAnchor;
  const prev = panel.def.compactStackAfter && panels.get(panel.def.compactStackAfter);
  if (!prev) return null;
  const prevAnchor = compactAnchorFor(prev);
  if (!prevAnchor) return null;
  const prevHeight = prev.el.getBoundingClientRect().height || 0;
  return { ...prevAnchor, top: (prevAnchor.top || 0) + prevHeight + COMPACT_STACK_GAP_PX };
}

/** Re-apply every compact panel's stacked position and publish the stack's
 *  bottom edge (read by the background dot in styles.css). */
function applyCompactPositions() {
  for (const panel of panels.values()) {
    if (panel.compactBtn && !panel.docked) panel.applyFloatPosition(derivedFloatPos(panel));
  }
  applyCompactLauncherPositions();
  document.documentElement.style.setProperty('--compact-stack-bottom', `${compactStackBottomPx()}px`);
}

/** Lowest bottom edge of any CURRENTLY-compact icon/toolbar. Checks
 *  panel.compact explicitly: Measure is right-anchored in its normal toolbar
 *  layout too, and reacting to that ordinary height would be wrong. */
function compactStackBottomPx() {
  let bottom = 0;
  for (const panel of panels.values()) {
    if (!panel.compactBtn || !panel.compact || panel.docked || !panel.el.isConnected) continue;
    const rect = panel.el.getBoundingClientRect();
    if (rect.height) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

// ---- compact home: a side-dock sheet behind a launcher icon -----------------
// A def may declare
//   compactHome: { side, icon, label, anchor }
// meaning: below the compact breakpoint this window is too big to unfold over
// the scene, so it moves into the side dock (a sheet on `side`) and is raised
// by a standalone round icon parked at `anchor`. Unrelated to compactIcon /
// compactStackAfter above, which fold a floating TOOLBAR into an icon that
// unfolds in place — that only works for windows small enough to overlay.
//
// The launcher is deliberately not a PanelWindow: it carries no state, is
// never persisted, and reuses the compact-icon chrome by wearing the same
// classes (panelWindow.css keys on them). It has no data-panel-id, so panel
// lookups never match it.

/** @type {Map<string, HTMLElement>} */
const compactLaunchers = new Map();

// The dock's edge and its collapsed flag are global, persisted preferences, so
// a compact home only ever BORROWS them: both go back when the dock empties
// again, and neither borrowed value is persisted. Without that, one visit at
// phone width left the dock on 'bottom' and collapsed forever — and BOTH of
// `#viewArea.split-dock-bottom` and `.split-pane-collapsed` turn OFF the rule
// that narrows #view for a right-side pane (sideDock.css), so a later split
// view silently stopped shrinking the scene at all.
/** @type {{side: string, collapsed: boolean, toSide: string}|null} */
let borrowedDock = null;

/** Which edge a compact home opens on for the current orientation. Portrait
 *  phones get the bottom sheet (compactHome.side); rotate to landscape and the
 *  scene needs its vertical space, so the panel opens as a right-side pane
 *  instead of a bottom sheet that would leave the view a thin strip. */
function compactSheetSideFor(home) {
  if (window.innerWidth > window.innerHeight) return 'right';
  return (home && home.side) || 'bottom';
}

/** Move a window into its compact home. The sheet starts LOWERED — the launcher
 *  icon is the deliberate way in. Auto-raising it buried the scene the moment a
 *  hand-held user loaded a structure; tapping the launcher (toggleCompactSheet)
 *  raises it, non-collapsed. */
function sideHomePanel(panel) {
  const home = compactHomeOf(panel);
  // Whoever materializes the dock picks its edge; a dock occupied by OTHER
  // windows is never silently relocated (same rule as a drag-and-drop into the
  // dock). "Occupied by others" ignores this panel itself: on Reset UI the sheet
  // is still attached from before, and a bare `!order.length` would then read as
  // occupied and skip re-establishing the bottom edge — leaving it a right,
  // expanded tab instead of the bottom sheet.
  const { order, side, collapsed } = getSideDockLayout();
  const materializing = order.every((id) => id === panel.id);
  // Dock BEFORE borrowing: both setters below reach releaseCompactHome through
  // the reserve sync, and an empty dock would hand its state straight back.
  sideDockPanel(panel, { front: true, expand: false });
  if (!materializing) return;
  const toSide = compactSheetSideFor(home);
  borrowedDock = { side, collapsed, toSide };
  if (side !== toSide) setSideDockSide(toSide);
  setSideDockCollapsed(true);
}

/** Give the dock's edge and collapsed state back once no window is left in it.
 *  The edge is left alone if it has since been changed by hand — that is a
 *  deliberate choice, not ours. */
function releaseCompactHome() {
  if (!borrowedDock) return;
  const { order, side } = getSideDockLayout();
  if (order.length) return;
  const { side: from, collapsed, toSide } = borrowedDock;
  borrowedDock = null; // cleared first: both setters below re-enter here
  if (side === toSide) setSideDockSide(from);
  setSideDockCollapsed(collapsed);
}

/** Raise this window's sheet, or lower it if it is already the one showing.
 *  Re-picks the edge for the current orientation on every raise, so a phone
 *  rotated after startup opens the panel on the right (landscape) or bottom
 *  (portrait) rather than wherever it last materialized. */
function toggleCompactSheet(panel) {
  const side = getSideDockLayout();
  if (!side.collapsed && side.front === panel.id) {
    setSideDockCollapsed(true);
  } else {
    const toSide = compactSheetSideFor(compactHomeOf(panel));
    if (side.side !== toSide) {
      setSideDockSide(toSide);
      if (borrowedDock) borrowedDock.toSide = toSide;
    }
    sideDockPanel(panel, { front: true, expand: true });
    setSideDockCollapsed(false);
  }
  scheduleSave();
}

function buildCompactLauncher(panel) {
  const home = compactHomeOf(panel);
  const el = document.createElement('div');
  el.className = 'cv-panel cv-floating cv-compact cv-collapsed';
  el.dataset.compactLauncher = panel.id;
  const bar = document.createElement('div');
  bar.className = 'cv-panel-titlebar';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cv-panel-compact-btn';
  btn.title = home.label || panel.def.title || '';
  const img = document.createElement('img');
  img.src = home.icon;
  img.alt = '';
  btn.appendChild(img);
  btn.addEventListener('click', () => toggleCompactSheet(panel));
  bar.appendChild(btn);
  el.appendChild(bar);
  document.body.appendChild(el);
  compactLaunchers.set(panel.id, el);
}

/** Create/remove the launcher icons for the current viewport. */
function updateCompactLaunchers() {
  let changed = false;
  for (const panel of panels.values()) {
    if (!compactHomeOf(panel)) continue;
    const el = compactLaunchers.get(panel.id);
    const want = compactViewport && !panel.el.hidden;
    if (want && !el) {
      buildCompactLauncher(panel);
      changed = true;
    } else if (!want && el) {
      el.remove();
      compactLaunchers.delete(panel.id);
      changed = true;
    }
  }
  applyCompactLauncherPositions();
  // Gaining or losing a launcher changes which side-docked windows still need
  // a pull-tab on the collapsed edge.
  if (changed) refreshSideDockTabs();
}

/** Keep each launcher clear of the pane it opens, so a raised sheet pushes its
 *  own icon ahead of it instead of swallowing the control that lowers it
 *  again. Measured from the pane, not from the reserve the floating windows
 *  use: on a compact viewport the pane overlays the scene and reserves 0. */
function applyCompactLauncherPositions() {
  if (!compactLaunchers.size) return;
  const over = sideDockOverlapPx();
  for (const [id, el] of compactLaunchers) {
    const panel = panels.get(id);
    if (!panel) continue;
    const pos = { ...(compactHomeOf(panel).anchor || { right: 20, bottom: 20 }) };
    if (typeof pos.right === 'number') pos.right += over.right;
    if (typeof pos.bottom === 'number') pos.bottom += over.bottom;
    applyEdgeAnchors(el, pos);
  }
}

/** After any dock mutation, docked panels' sort keys follow their DOM order. */
function resequenceSortKeys() {
  dockedPanels().forEach((p, i) => { p.sortKey = i; });
}

// ---- drag-to-reorder inside the dock ---------------------------------------

function beginDockReorder(panel, startEv) {
  clearAutoDocked(panel);
  const el = panel.el;
  const bar = panel.titlebar;
  const elH = el.offsetHeight;
  const startTop = el.offsetTop; // #dock is position:relative
  const startY = startEv.clientY;
  const grabDX = startEv.clientX - el.getBoundingClientRect().left;
  // The side panel doesn't move mid-drag, so its edge can be captured once.
  const uiRect = (document.getElementById('ui') || dockEl).getBoundingClientRect();

  const placeholder = document.createElement('div');
  placeholder.className = 'cv-dock-placeholder';
  placeholder.style.height = `${elH}px`;
  dockEl.insertBefore(placeholder, el);

  el.classList.add('cv-dragging');
  el.style.position = 'absolute';
  el.style.top = `${startTop}px`;
  el.style.left = '0';
  el.style.right = '0';

  try { bar.setPointerCapture(startEv.pointerId); } catch { /* synthetic event */ }

  let finished = false;
  const removeListeners = () => {
    bar.removeEventListener('pointermove', onMove);
    bar.removeEventListener('pointerup', onUp);
    bar.removeEventListener('pointercancel', onUp);
    activeDockGestures.delete(panel);
  };
  const clearDragStyles = () => {
    el.classList.remove('cv-dragging');
    el.style.position = '';
    el.style.top = '';
    el.style.left = '';
    el.style.right = '';
  };
  const cancel = () => {
    if (finished) return;
    finished = true;
    removeListeners();
    dockEl.insertBefore(el, placeholder);
    placeholder.remove();
    clearDragStyles();
    try { bar.releasePointerCapture(startEv.pointerId); } catch { /* already released */ }
    resequenceSortKeys();
  };
  activeDockGestures.set(panel, cancel);

  const onMove = (ev) => {
    // Dragged far enough right of the dock: pull the panel out and continue
    // the same gesture as a floating move.
    if (panelPrefs.dragOutOfDock && canFloatPanels() && dockOccupiesSpace()
        && ev.clientX > uiRect.right + DRAG_OUT_PX) {
      finished = true;
      removeListeners();
      try { bar.releasePointerCapture(startEv.pointerId); } catch { /* already released */ }
      // Land in the placeholder slot FIRST so floatPanel records that slot as
      // redockBeforeId (panel.docked is still true) — the dock button then
      // restores the panel to where it was pulled from.
      dockEl.insertBefore(el, placeholder);
      placeholder.remove();
      el.classList.remove('cv-dragging');
      el.style.position = '';
      el.style.top = '';
      el.style.left = '';
      el.style.right = '';
      const barH = bar.offsetHeight || 24;
      const pos = clampPos({
        left: ev.clientX - Math.min(grabDX, 180), // keep the grip near the pointer
        top: ev.clientY - Math.round(barH / 2),
      });
      floatPanel(panel, pos, { noDockShift: true, user: true });
      panel.beginFloatDrag(ev); // gesture continues as a floating move
      return;
    }

    const maxTop = Math.max(dockEl.scrollHeight - elH, 0);
    const top = Math.min(Math.max(startTop + (ev.clientY - startY), 0), maxTop);
    el.style.top = `${top}px`;

    // Move the placeholder to the slot whose midpoint the POINTER crossed.
    // (Comparing the dragged panel's centre instead would make the top slot
    // unreachable: with the panel clamped at top 0, its centre can never rise
    // above half its own height, i.e. never above the first bar's midpoint.)
    const pointerY = ev.clientY - dockEl.getBoundingClientRect().top;
    let before = null;
    for (const sib of dockedPanels()) {
      if (sib === panel) continue;
      if (pointerY < sib.el.offsetTop + sib.el.offsetHeight / 2) { before = sib.el; break; }
    }
    if (placeholder.nextElementSibling !== before) dockEl.insertBefore(placeholder, before);
  };

  const onUp = () => {
    if (finished) return;
    finished = true;
    removeListeners();
    dockEl.insertBefore(el, placeholder);
    placeholder.remove();
    clearDragStyles();
    resequenceSortKeys();
    scheduleSave();
  };

  bar.addEventListener('pointermove', onMove);
  bar.addEventListener('pointerup', onUp);
  bar.addEventListener('pointercancel', onUp);
}

// ---- persistence ------------------------------------------------------------

function defaultSideDockLayout() {
  return { order: [], front: null, collapsed: false, fraction: null, side: 'right' };
}

// Entries for windows whose meaning changed shape across versions — dropped
// at migration so the new defaults apply. v2's eos/landscape/splitDemo were
// "collapsed stub in the main dock" (the split-view era); v3's eos/landscape
// were "one merged window, side dock, closed" (one dev iteration) — both
// gone now that eos/landscape are main-dock controls windows with separate
// eosPlots/landscapePlots side-dock windows.
const DROPPED_V2_IDS = ['eos', 'landscape', 'splitDemo'];
const DROPPED_V3_IDS = ['eos', 'landscape'];

function loadStoredLayout() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const panelsIn = parsed.panels && typeof parsed.panels === 'object' ? parsed.panels : {};
    const orderIn = Array.isArray(parsed.dockOrder) ? parsed.dockOrder : [];
    if (parsed.version === LAYOUT_VERSION) {
      stored = {
        dockOrder: orderIn,
        panels: panelsIn,
        rightDock: parsed.rightDock && typeof parsed.rightDock === 'object'
          ? { ...defaultSideDockLayout(), ...parsed.rightDock }
          : defaultSideDockLayout(),
      };
    } else if (parsed.version === 3) {
      // v3 -> v4 migration: same shape; only the stale eos/landscape entries
      // (and their side-dock slots) are dropped.
      const panelsOut = {};
      for (const [id, e] of Object.entries(panelsIn)) {
        if (DROPPED_V3_IDS.includes(id) || !e || typeof e !== 'object') continue;
        panelsOut[id] = e;
      }
      const rdIn = parsed.rightDock && typeof parsed.rightDock === 'object' ? parsed.rightDock : {};
      const rd = { ...defaultSideDockLayout(), ...rdIn };
      rd.order = (Array.isArray(rd.order) ? rd.order : []).filter((id) => !DROPPED_V3_IDS.includes(id));
      if (DROPPED_V3_IDS.includes(rd.front)) rd.front = null;
      stored = {
        dockOrder: orderIn.filter((id) => !DROPPED_V3_IDS.includes(id)),
        panels: panelsOut,
        rightDock: rd,
      };
    } else if (parsed.version === 2) {
      // v2 -> v4 migration: docked (boolean) becomes dock ('left'|false);
      // float positions and collapse states survive verbatim.
      const panelsOut = {};
      for (const [id, e] of Object.entries(panelsIn)) {
        if (DROPPED_V2_IDS.includes(id) || !e || typeof e !== 'object') continue;
        panelsOut[id] = {
          dock: e.docked ? 'left' : false,
          closed: false,
          collapsed: !!e.collapsed,
          bar: !!e.bar,
          pos: e.pos,
        };
      }
      stored = {
        dockOrder: orderIn.filter((id) => !DROPPED_V2_IDS.includes(id)),
        panels: panelsOut,
        rightDock: defaultSideDockLayout(),
      };
    }
    // v1 (or unknown) blobs are discarded, as before.
  } catch { /* corrupted layout -> defaults */ }
}

/** >0 while applyPanelAvailability runs: its changes schedule no save. */
let layoutSaveMuted = 0;

function scheduleSave() {
  if (layoutSaveMuted) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = 0; saveLayout(); }, SAVE_DEBOUNCE_MS);
}

// "Clear local data" (state/structurePrefs.js clearLocalData): a layout save
// still in its debounce window would otherwise land after the wipe.
onClearLocalData(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = 0;
});

/**
 * Validate a stored/default floating position without altering its values:
 * per axis keep one anchor key if it is a plausible finite px number, else
 * return null so the caller falls back. Unlike clampPos this never rewrites
 * an off-viewport position — clamping is derived at apply time instead.
 */
function sanitizePos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const ok = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 20000;
  const out = {};
  if (ok(pos.left)) out.left = pos.left;
  else if (ok(pos.right)) out.right = pos.right;
  if (ok(pos.top)) out.top = pos.top;
  else if (ok(pos.bottom)) out.bottom = pos.bottom;
  if ((out.left === undefined && out.right === undefined)
      || (out.top === undefined && out.bottom === undefined)) return null;
  return out;
}

/** Keep a NEW floating position (undock spot, drag-out, defaults) reachable
 *  in the current viewport. Remembered positions are NOT clamped with this —
 *  they stay verbatim and are clamped only at apply time (derivedFloatPos). */
function clampPos(pos) {
  const out = { ...pos };
  if (typeof out.left === 'number') {
    out.left = Math.min(Math.max(out.left, 0), Math.max(window.innerWidth - 80, 0));
  }
  if (typeof out.top === 'number') {
    out.top = Math.min(Math.max(out.top, 0), Math.max(window.innerHeight - 40, 0));
  }
  if (typeof out.bottom === 'number') {
    out.bottom = Math.min(Math.max(out.bottom, 0), Math.max(window.innerHeight - 40, 0));
  }
  return out;
}
