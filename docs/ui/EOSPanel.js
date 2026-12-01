// EOS (Birch-Murnaghan equation-of-state) fitting control window: takes a
// Pressure/Energy/Volume dataset, fits it with SciPy (via Pyodide) and shows
// the fit parameters; the E-V/P-V plots live in their own window
// (EOSPlotsPanel.js, defaulting to the wide side dock), which THIS module
// activates whenever there is something to show — a dataset loaded or re-fit
// opens it, resetting the fit closes it.
//
// Three dataset sources, one at a time:
//   - loaded structures (fitFromStructures): the checked Files-table rows,
//     each at its last or shown frame (a set of relaxations), or every frame
//     of a trajectory — volume from the cell, energy and pressure (stress
//     trace / 3) from each frame. The fit then FOLLOWS its source: ticking or
//     unticking rows, a new step, a grown trajectory refit it, like the
//     Lattice Analysis plots follow theirs;
//   - a potential-computed scan (ingestComputedScan);
//   - a P/E/V data file (handlePrimaryFile).
// Whenever the dataset's points are frames, a click on a plotted point shows
// that frame, and the frame on screen is ringed in both plots.

import {
  CONVERSION_FACTORS, detectColumns, DataHeaderError, parseReferenceData, formatParam, EOS_FORMS, DEFAULT_EOS_FORM, eosForm,
} from '../eos/eosMath.js';
import { fitEOS, fitReferencePV, analyzeEOS } from '../eos/eosFit.js';
import { spaceGroupChanges, cellShapeSteps, SPACEGROUP_TOLERANCES } from '../eos/eosStructureChecks.js';
import { showPointsInLatticeAnalysis } from './LatticeAnalysisPanel.js';
import { plotEV, plotPV, plotDH, clearPlot, onEOSPointClick } from '../eos/eosPlots.js';
import {
  COMPARE_COLORS, perAtomPlotContext, overlayOf, normalisation, enthalpyDifference, headline, evPerAtom, pvPerAtom,
} from '../eos/eosCompare.js';
import { runEOSScan } from '../eos/eosCompute.js';
import { setRedrawHandler, setPlotVisible, getShowErrorPlots, getFlipPV } from './EOSPlotsPanel.js';
import { openPanel, closePanel, getPanel, isPanelActive } from './panels/PanelManager.js';
import { isRestoringKeptStructures, keptRestoreSelection } from './KeepStructures.js';
import { noticeDialog } from './ConfirmModal.js';
import { ensureActiveCalculator, snapshotCurrentStructure } from './BackendPanel/AtomisticPanels.js';
import { mountPotentialNotice, potentialLabel, potentialSource } from '../atomistic/potentialNotice.js';
import { createRow, updateRow, selectStructure, onRowOrderChange, onRowRename, openNamePopup } from './FileBrowswerPanel.js';
import { initializeUIOnLoad } from './StructureInputModule.js';
import { eosRecordFromFit, eosRecordToFit } from '../eos/eosRecord.js';
import { selectedTrajectoryContainer, checkedStructurePoints, trajectoryPoints } from './filesTablePoints.js';
import { latticePointSeries } from '../lattice/latticeSeries.js';
import { eosDatasetFromSeries } from '../eos/eosPoints.js';
import { fitText, branchesText, allText, compareTableText } from '../eos/eosCopyText.js';
import { onActiveStructureChange } from '../state/structures.js';
import { TrajectoryContainer } from '../model/index.js';
import { fileBrowser, structureShip, general } from '../state/store.js';
import { JOBS_CHANGED, cancelJob, runningJob, startJob } from '../host/jobs.js';
import { eosJobResult } from '../host/commands.js';

const state = {
  originalColumnData: null, // {volumes, energies, pressures, columnInfo} verbatim from file
  referenceRawParsed: null, // {volumes, pressures, errors} verbatim from reference file
  referenceRaw: null, // referenceRawParsed with volumes divided by referenceVolumeDivisor
  referenceVolumeDivisor: 1,
  referenceName: '', // the reference file's name (or the one an EOS trajectory saved)
  volumes: null, energies: null, pressures: null, // SI, sorted by volume
  pvResult: null,
  evResult: null,
  referenceFit: null,
  minEnergy: null,
  units: { energy: 'eV', pressure: 'GPa', volume: 'Å³' },
  // The frames behind the plotted points, sorted by volume 1:1 with the
  // plotted data (= plot customdata index): {container, step} each, plus a
  // hover label. Set for a dataset of loaded structures and for a computed
  // scan (its frames in its file-browser row); null for a data file. Rows
  // are looked up from the container at click time — rows can be deleted or
  // reordered. pointMatch says which point is "the one on screen": 'frame'
  // (same container and step) or 'row' (same container — a checked row's
  // point, whichever of its frames is shown).
  framePoints: null,
  frameLabels: null,
  pointMatch: 'frame',
  // The computed scan's file-browser <tr>: a re-run refreshes it in place.
  computedRow: null,
  // The loaded-structures source the fit follows (fitFromStructures), or
  // null: {source: 'selected' | 'trajectory', frame: 'last' | 'shown',
  // container (the trajectory fitted: the selected one, see followPoints)}.
  follow: null,
  // What the followed fit was made from: refit only when it changes.
  followKey: null,
  // In words, what the fitted points are ("5 checked structures, each at
  // its last frame"): the source an EOS trajectory's record keeps.
  sourceLabel: '',
  // Atoms per cell of the fitted points (the energy noise floor is per
  // atom), or null (a data file).
  nAtoms: null,
  // The checks of the shown fit (runChecks): analyze_eos's result, the
  // structural signals, whether they are running, and the two-branch view.
  checks: null,
  structureChecks: null,
  checksRunning: false,
  branchView: false,
  // The Files row whose saved EOS is the fit shown (showStoredEOS), or null
  // for any other fit (a data file, loaded structures, a computed scan, a
  // refit of the saved points in another form): Compare EOS marks it, and
  // selecting another saved row may replace it (followSavedSelection).
  savedRow: null,
};
/** A fit is running (fitAndDisplay): the user's own work, kept when a
 *  saved row is selected meanwhile. */
let fitRunning = false;

/** Above this many points the leave-one-out and branch searches wait for
 *  the Check for jumps button (the parameter checks always run). */
const JUMP_CHECK_MAX = 150;
/** Only the newest checks may show. */
let checkGeneration = 0;
/** The status line the shown fit set ("Fit complete.", ...): the checks add
 *  what they could not test to it, while it is still the one on show. */
let lastFitStatus = null;
// "Ignore warnings": the checks still run, but the plots carry none of their
// marks (flagged points, shaded volume gaps, the two branches) and the Checks
// list is hidden — for clean figures. For this session only: a fresh start
// shows what the checks find again.
let ignoreWarnings = false;

// "Compare EOS": the fits saved with EOS trajectories (Files rows carrying
// an EOS record), ticked to be drawn over the fit shown. Per cell or per
// atom (choice null: per atom when the atom counts differ); energies
// absolute; the ΔH(P) card on request. Each ticked row keeps its colour
// while ticked.
const compare = {
  /** @type {Set<object>} */ checked: new Set(),
  /** @type {Map<object, string>} */ colors: new Map(),
  /** @type {'cell'|'atom'|null} */ choice: null,
  showDH: false,
};
/** The rows the Compare list shows, in its order (its ticks index them). */
let compareRows = [];
/** A row's own id: the Compare list's keys (names can repeat:
 *  eos_bm3_7_structures twice) and the follow key's rows (a row deleted and
 *  loaded again, same place and numbers, is another row). */
const compareIds = new WeakMap();
let nextCompareId = 1;
function compareIdOf(container) {
  if (!compareIds.has(container)) compareIds.set(container, `cmp${nextCompareId++}`);
  return compareIds.get(container);
}
// Generation of the reference refit (refitReference).
let referenceGeneration = 0;

// The "From loaded structures" choices, kept across rebuilds (a structure
// switch rebuilds this window): which set ('auto' until picked: the checked
// rows when any are ticked, else the selected trajectory) and which frame of
// each checked row is its point.
let structSourceChoice = 'auto';
let structFrameChoice = 'last';

/** The equation of state every fit uses (an EOS_FORMS id): the window's
 *  "Equation of state" select, or run_eos's `eos` (setEOSForm). */
let eosFormChoice = DEFAULT_EOS_FORM;

/** Only the newest fit may show its result (fast unit switches, a followed
 *  source changing while SciPy runs). */
let fitGeneration = 0;
/** Only the newest loaded-structures read may go on to fit. */
let structToken = 0;

const PANEL_BODY_ID = 'cvPanelBody-eos';

// Compute and Stop follow the job list (host/jobs.js), whoever started the
// run: a scan is an eos job, as the host's run_eos, so a panel rebuild
// mid-scan can't start a second one, and Stop cancels the running scan.
function syncComputeButtons() {
  const busy = runningJob();
  const compute = /** @type {HTMLButtonElement|null} */ (document.getElementById('eosComputeBtn'));
  const stop = /** @type {HTMLButtonElement|null} */ (document.getElementById('eosComputeStopBtn'));
  if (compute) compute.disabled = !!busy;
  if (stop) stop.disabled = !(busy?.kind === 'eos' && !busy.cancelled);
}
document.addEventListener(JOBS_CHANGED, syncComputeButtons);

/** The dataset in Å³ / eV / GPa, sorted by volume (stably: a dataset that
 *  arrives sorted keeps its order, so plot indices still match its frames).
 *  `native` data (loaded structures, a computed scan) is already in those
 *  units: the window's unit selectors are for data files only. Energies or
 *  pressures may be absent (null). */
function toSI(columnData, units) {
  const factor = (kind, unit) => (columnData.native ? 1 : (CONVERSION_FACTORS[kind][unit] ?? 1));
  const hasEnergy = Array.isArray(columnData.energies);
  const hasPressure = Array.isArray(columnData.pressures);
  const volumes = columnData.volumes.map((v) => v * factor('volume', units.volume));
  const energies = hasEnergy ? columnData.energies.map((e) => e * factor('energy', units.energy)) : null;
  const pressures = hasPressure ? columnData.pressures.map((p) => p * factor('pressure', units.pressure)) : null;
  const combined = volumes.map((v, i) => ({ v, e: hasEnergy ? energies[i] : null, p: hasPressure ? pressures[i] : null }))
    .sort((a, b) => a.v - b.v);
  return {
    volumes: combined.map((d) => d.v),
    energies: hasEnergy ? combined.map((d) => d.e) : null,
    pressures: hasPressure ? combined.map((d) => d.p) : null,
  };
}

// The status and data lines, kept for the window's rebuilds: a structure
// switch — a click on a plotted frame, too — rebuilds this window's body.
let statusText = '';
let dataInfoText = '';
/** A row whose saved EOS the status line offers to show (one click), or
 *  null: a saved row was selected while the window shows a fit of the
 *  user's own, which stays. */
let statusOffer = null;

/** Set the status line; `offer` (a row with a saved EOS) adds a "Show
 *  <row>'s saved EOS" button to it. */
function setStatus(container, text, offer = null) {
  statusText = text;
  statusOffer = offer;
  renderStatus(container);
}

/** Draw the status line (text and the offer, while its row is loaded). */
function renderStatus(container) {
  const el = container?.querySelector('.eos-status');
  if (!el) return;
  el.textContent = statusText;
  const row = statusOffer && structureShip.container.includes(statusOffer) && savedFitOf(statusOffer) ? statusOffer : null;
  if (!row) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'eosShowOfferedBtn';
  btn.className = 'eos-status-action';
  btn.textContent = `Show ${row.fileName ?? 'the row'}'s saved EOS`;
  btn.title = 'Replace the fit shown by the EOS saved with this row';
  btn.addEventListener('click', () => {
    showStoredEOS(row).catch((error) => {
      setStatus(container, `Error: ${error.message}`);
      console.error(error);
    });
  });
  el.append(' ', btn);
}

function setPyodideStatus(container, text) {
  const el = container.querySelector('.eos-pyodide-status');
  if (el) el.textContent = text;
}

function setComputeStatus(container, text) {
  const el = container.querySelector('.eos-compute-status');
  if (el) el.textContent = text;
}

/** The line under the data sources that says what the fitted data are. */
function setDataInfo(container, text) {
  dataInfoText = text;
  const el = container?.querySelector('.eos-column-info');
  if (el) el.textContent = text;
}

/** The window's body when its content is built, else null. */
function builtBody() {
  const body = document.getElementById(PANEL_BODY_ID);
  return body?.querySelector('.eos-results') ? body : null;
}

function isPlotExpanded(plotId) {
  return !!document.getElementById(`${plotId}-wrapper`)?.classList.contains('expanded');
}

function safeRedraw(plotId) {
  redraw(plotId).catch((error) => console.error(error));
}

/** There is something to show: make sure the plots window is open (front tab
 *  of the side dock by default — or wherever the user last put it). */
function ensurePlotsWindowOpen() {
  openPanel('eosPlots');
}

/** Index (into the plotted, volume-sorted data) of the point on screen in
 *  the viewer, or null — see state.pointMatch. */
function shownPointIndex() {
  const points = state.framePoints;
  if (!points?.length) return null;
  const shown = structureShip.container[fileBrowser.selectedRowIndex];
  if (!shown) return null;
  const step = Number.isInteger(fileBrowser.stepInput) ? fileBrowser.stepInput : 0;
  const k = state.pointMatch === 'row'
    ? points.findIndex((p) => p.container === shown)
    : points.findIndex((p) => p.container === shown && p.step === step);
  return k >= 0 ? k : null;
}

async function redraw(plotId) {
  const isExpanded = isPlotExpanded(plotId);
  // Reset clears the fitted result and its source data separately. A queued
  // redraw can observe the result after its volumes are gone; cancel it.
  if (!state.volumes?.length) return;
  const pointCtx = {
    // The form the shown fit was made in (a switch refits; until then the
    // curves stay those of the fit on screen).
    form: state.pvResult?.form ?? state.evResult?.form ?? eosFormChoice,
    labels: state.frameLabels?.length === state.volumes.length ? state.frameLabels : null,
    currentIndex: state.framePoints?.length === state.volumes.length ? shownPointIndex() : null,
    marks: checkMarks(),
    branches: state.branchView && !ignoreWarnings ? branchCurves() : null,
  };
  // Compare EOS: the saved fits ticked, drawn over this one, and everything
  // per atom when that is the normalisation.
  const view = compareView();
  const perAtom = (ctx) => ({
    ...(view.mode === 'atom' ? perAtomPlotContext(ctx, state.nAtoms) : ctx),
    overlays: view.overlays, units: view.units,
  });
  if (plotId === 'ev-plot' && state.evResult) {
    await plotEV('ev-plot', perAtom({ volumes: state.volumes, energies: state.energies, evParams: state.evResult.params, ...pointCtx }), isExpanded);
  } else if (plotId === 'pv-plot' && (state.pvResult || state.evResult)) {
    // Without pressures (frames with no stress) the card shows the pressure
    // the E-V fit implies.
    await plotPV('pv-plot', perAtom({
      volumes: state.volumes,
      pressures: state.pressures,
      pvParams: state.pvResult?.params ?? null,
      evParams: state.evResult?.params,
      referenceData: state.referenceRaw,
      referenceFit: state.referenceFit,
      showErrorPlots: getShowErrorPlots(),
      flip: getFlipPV(),
      ...pointCtx,
    }), isExpanded);
    // The fit shown changed, or how it is drawn: the ΔH card follows.
    safeRedraw('dh-plot');
  } else if (plotId === 'dh-plot') {
    const dh = view.dh;
    setPlotVisible('dh-plot', !!dh?.curves.length);
    if (dh?.curves.length) await plotDH('dh-plot', dh, isExpanded);
  }
}

// A fit statistic; null when SciPy's was not finite (eosFit.js).
function formatStat(value, unit) {
  return Number.isFinite(value) ? `${value.toFixed(6)} ${unit}` : 'N/A';
}

function updateResultsUI(container) {
  const { pvResult, evResult } = state;
  if (!pvResult && !evResult) return;

  const q = (sel) => container.querySelector(sel);
  // A parameter the form holds (K0' = 4 in BM2) is no fit result: say so.
  const param = (r, i) => (r.fixed?.[i] ? `${r.params[i]} (fixed)` : formatParam(r.params[i], r.errors?.[i]));
  container.querySelector('.eos-pv-results').hidden = !pvResult;
  if (pvResult) {
    q('#eos-pv-title').textContent = `P-V Fit (${eosForm(pvResult.form).label})`;
    q('#eos-pv-V0').textContent = `${formatParam(pvResult.params[0], pvResult.errors?.[0])} Å³`;
    q('#eos-pv-K0').textContent = `${formatParam(pvResult.params[1], pvResult.errors?.[1])} GPa`;
    q('#eos-pv-K0Prime').textContent = param(pvResult, 2);
    q('#eos-pv-rms').textContent = formatStat(pvResult.fitStats.rms, 'GPa');
    q('#eos-pv-maxres').textContent = formatStat(pvResult.fitStats.maxRes, 'GPa');
    q('#eos-pv-points').textContent = String(pvResult.fitStats.nPoints);
  }

  container.querySelector('.eos-ev-results').hidden = !evResult;
  if (evResult) {
    q('#eos-ev-title').textContent = `E-V Fit (${eosForm(evResult.form).label})`;
    q('#eos-ev-E0').textContent = `${formatParam(evResult.params[0], evResult.errors?.[0])} eV`;
    q('#eos-ev-V0').textContent = `${formatParam(evResult.params[1], evResult.errors?.[1])} Å³`;
    q('#eos-ev-K0').textContent = `${formatParam(evResult.params[2], evResult.errors?.[2])} GPa`;
    q('#eos-ev-K0Prime').textContent = param(evResult, 3);
    q('#eos-ev-rms').textContent = formatStat(evResult.fitStats.rms, 'eV');
    q('#eos-ev-maxres').textContent = formatStat(evResult.fitStats.maxRes, 'eV');
    q('#eos-ev-points').textContent = String(evResult.fitStats.nPoints);
  }

  container.querySelector('.eos-results').hidden = false;
  updateTrajectoryButton(container);
  renderCompare(container);
}

/** Whether the shown fit can become an EOS trajectory: its points are frames
 *  of structures still loaded. */
function canCreateTrajectory() {
  const points = state.framePoints;
  return !!(points?.length && state.volumes?.length === points.length && (state.pvResult || state.evResult)
    && points.every((p) => structureShip.container.includes(p.container)));
}

/** Why the shown fit cannot become an EOS trajectory, in words, or null
 *  when it can (the host's build_eos_trajectory asks this first). */
export function eosTrajectoryUnavailable() {
  if (canCreateTrajectory()) return null;
  if (!state.pvResult && !state.evResult) {
    return 'The EOS Fitting window shows no fit: run run_eos, or fit loaded structures in the window first';
  }
  if (!state.framePoints?.length) return 'The EOS fit shown is of a data file, which has no structures to make frames of';
  return 'A fitted structure is no longer loaded: fit again first';
}

function updateTrajectoryButton(container) {
  const btn = /** @type {HTMLButtonElement|null} */ (container?.querySelector('#eosCreateTrajBtn'));
  if (!btn) return;
  const ok = canCreateTrajectory();
  btn.disabled = !ok;
  btn.title = ok
    ? 'Make a new trajectory of the fitted structures (in volume order) that carries this fit; Download ▸ CrysViz saves both as a .crysviz session'
    : (state.framePoints?.length
      ? 'A fitted structure is no longer loaded: fit again to make a trajectory'
      : 'Only a fit of structures (loaded or computed) can become a trajectory: a data file has no structures');
}

/** Drop the shown fit: its tables and curves belong to the data it was
 *  made from, not to a dataset being fitted now or one that failed. */
async function clearShownFit(container) {
  state.pvResult = null;
  state.evResult = null;
  setSavedRow(null);
  clearChecks();
  container.querySelector('.eos-results').hidden = true;
  setPlotVisible('dh-plot', false);
  await Promise.all([clearPlot('ev-plot'), clearPlot('pv-plot'), clearPlot('dh-plot')]);
}

/** The status line for a fit that ran but did not converge (eosFit.js). */
function unconvergedStatus(fits) {
  const sentence = (names, what) => `The ${names.join(' and ')} fit${names.length > 1 ? 's' : ''} did not converge: ${what}`;
  const named = (reason) => fits.filter(([, r]) => r?.failed === reason).map(([name]) => name);
  const parts = [];
  const guesses = named('not-converged');
  const noErrors = named('no-errors');
  if (noErrors.length) {
    parts.push(sentence(noErrors, `${noErrors.length > 1 ? 'their' : 'its'} errors are infinite (too few or degenerate points), so the values shown have none.`));
  }
  if (guesses.length) {
    parts.push(sentence(guesses, `the values shown are ${guesses.length > 1 ? 'their' : 'its'} starting guesses.`));
  }
  return parts.join(' ');
}

/**
 * Fit state.originalColumnData and show it. `openPlots` (default) opens the
 * plots window first; a refit of a followed source passes false, so a
 * plots window the user closed stays closed (it still draws when open).
 * Resolves to the fit, or null when it could not run or a newer fit took
 * over while SciPy was busy.
 */
async function fitAndDisplay(container, { openPlots = true } = {}) {
  fitRunning = true;
  try {
    return await fitAndDisplayInner(container, { openPlots });
  } finally {
    fitRunning = false;
  }
}

async function fitAndDisplayInner(container, { openPlots = true } = {}) {
  const generation = ++fitGeneration;
  // A dataset is loaded (or re-fit) — open the plots window BEFORE drawing so
  // the plot elements exist and the user sees the result appear.
  if (openPlots) ensurePlotsWindowOpen();
  // The previous file's results must not stay up while this one is fitted,
  // nor after its fit fails, as if they were this file's.
  await clearShownFit(container);
  try {
    const si = toSI(state.originalColumnData, state.units);
    const hasEnergy = Array.isArray(si.energies);
    state.volumes = si.volumes;
    state.energies = si.energies;
    state.pressures = si.pressures;
    state.minEnergy = hasEnergy ? Math.min(...si.energies) : null;

    setStatus(container, 'Fitting with SciPy…');
    const { pvResult, evResult } = await fitEOS(si.volumes, si.energies, si.pressures,
      (text) => setPyodideStatus(container, text), { form: eosFormChoice });
    if (generation !== fitGeneration) return null; // a newer dataset is being fitted
    setPyodideStatus(container, 'Fit engine: SciPy');
    // A fit that could not run shows nothing; one that did not converge shows
    // its starting guesses, and says so (both used to read "Fit complete.").
    if ([pvResult, evResult].some((r) => r?.failed === 'error')) {
      setStatus(container, 'Error: the fit failed (details in the browser console). Check the detected columns and units.');
      closePanel('eosPlots');
      return null;
    }
    const unconverged = unconvergedStatus([['P–V', pvResult], ['E–V', evResult]]);
    state.pvResult = pvResult;
    state.evResult = evResult;

    updateResultsUI(container);
    setPlotVisible('ev-plot', !!evResult);
    setPlotVisible('pv-plot', true);
    if (evResult) await redraw('ev-plot');
    await redraw('pv-plot');
    setStatus(container, unconverged || 'Fit complete.');
    lastFitStatus = statusText;
    // The checks run behind the shown fit; their marks appear when done.
    runChecks().catch((error) => console.error('EOS checks failed:', error));
    return { pvResult, evResult };
  } catch (error) {
    if (generation !== fitGeneration) return null;
    setStatus(container, `Error: ${error.message}`);
    console.error(error);
    await clearShownFit(container);
    closePanel('eosPlots');
  }
  return null;
}

async function resetFit(container) {
  setSavedRow(null);
  state.originalColumnData = null;
  state.volumes = null;
  state.energies = null;
  state.pressures = null;
  state.pvResult = null;
  state.evResult = null;
  state.minEnergy = null;
  fitGeneration += 1; // a fit still running must not show up after the reset
  // Nor its checks: the Checks list stayed, its last run's findings under
  // "Fit cleared." (or "Checking the fit…" for good, reset mid-run).
  clearChecks();
  // Frame-backed teardown: stop following, drop the frames and unhook the
  // plot clicks. The frames' rows (a computed scan's row is a loaded
  // trajectory like any other) stay — Reset clears the FIT, and a re-run
  // reuses/refreshes a scan's row anyway.
  setFramePoints(null);
  state.follow = null;
  state.followKey = null;
  structToken += 1;
  updateStructControls();
  setComputeStatus(container, '');
  const fileInput = container.querySelector('#eosFileInput');
  if (fileInput) fileInput.value = '';
  setDataInfo(container, '');
  container.querySelector('.eos-results').hidden = true;
  setPlotVisible('ev-plot', false);
  // Nothing left to show — close the plots window immediately (it reopens on
  // the next fit); the plot clearing below may first await Plotly loading.
  closePanel('eosPlots');
  setPlotVisible('dh-plot', false);
  await Promise.all([clearPlot('ev-plot'), clearPlot('pv-plot'), clearPlot('dh-plot')]);
  setStatus(container, 'Fit cleared.');
}

async function handlePrimaryFile(container, file) {
  setStatus(container, 'Reading file…');
  const text = await file.text();
  const lines = text.trim().split('\n').filter((l) => l.trim() !== '');
  try {
    const columnData = detectColumns(lines);
    state.originalColumnData = columnData;
    // A file's points are no frames, and it replaces a followed source.
    stopFollowing();
    setFramePoints(null);
    state.nAtoms = null; // unknown: the energy noise floor is per cell

    const { p, e, v, headers, skipped } = columnData.columnInfo;
    // Which column is which, by the header's names.
    const column = (label, i) => `${label}: ${i + 1} ("${headers[i]}")`;
    const found = [column('Volume', v), ...(e >= 0 ? [column('Energy', e)] : []), ...(p >= 0 ? [column('Pressure', p)] : [])];
    const only = e < 0 ? ' — no Energy column, P-V only' : (p < 0 ? ' — no Pressure column, E-V only' : '');
    const skippedNote = skipped ? `; ${plural(skipped, 'row')} without numbers skipped` : '';
    setDataInfo(container, `${file.name}: columns — ${found.join(', ')}${only}${skippedNote}.`);
  } catch (error) {
    // Nothing was read: whatever is shown stays, and says so.
    const kept = state.volumes?.length ? ' The fit shown is still of the previous data.' : '';
    if (error instanceof DataHeaderError) {
      // Columns are only taken by their names (a volume, an energy and a
      // pressure cannot be told apart by their values across units): ask
      // for the header in a notice the user cannot miss.
      setStatus(container, `${file.name}: ${error.code === 'NO_HEADER' ? 'no column header' : 'its header does not name the columns'} — not fitted.${kept}`);
      void noticeDialog(`${file.name}: ${error.message}`, {
        title: error.code === 'NO_HEADER' ? 'No column header found' : 'Columns not named',
        detail: '# V E P\n40.0  -10.10  5.0\n42.0  -10.30  1.0\n…',
      });
      return;
    }
    setStatus(container, `Error: ${file.name} could not be read: ${error.message}${kept}`);
    // A message first: Firefox prints a lone Error argument as just "Error".
    console.error(`EOS: ${file.name} could not be read:`, error);
    return;
  }
  await fitAndDisplay(container);
}

/** Register (or refresh, on a re-run) the computed scan as a file-browser row
 *  named eos_<potential>_<source row> — each point's structure is a frame, so
 *  the scan is scrubbable/selectable like any loaded trajectory. Returns the
 *  row's container (null without a Files table). */
function registerScanRow(scan, potential) {
  const tbody = document.querySelector('#objectTable tbody');
  if (!tbody) return null;
  const source = structureShip.container[fileBrowser.selectedRowIndex]?.fileName ?? 'structure';
  let name = `eos_${potential}_${source}`;
  const row = state.computedRow;
  if (row && row.isConnected) {
    // Re-run: swap the frames into the existing row's container instead of
    // piling up a new row per scan. The container index tracks the row's
    // live table position (row deletion splices both in step).
    const rowIndex = Array.from(row.parentElement.children).indexOf(row);
    const container = structureShip.container[rowIndex];
    if (container) {
      // Re-scanning from one of the scan's own frames keeps the row's name
      // rather than nesting eos_ prefixes.
      if (rowIndex === fileBrowser.selectedRowIndex) name = container.fileName;
      // Swap in a fresh store-backed container rather than replacing the
      // structures array in place — a trajectory container's frame count is
      // owned by its store, so array surgery cannot re-seat it.
      const rebuilt = TrajectoryContainer.fromStructures(name, scan.structures);
      rebuilt.dataSource = potentialSource(potential);
      rebuilt.cameraSnapshot = container.cameraSnapshot;
      rebuilt.featureSnapshot = container.featureSnapshot;
      // The selected row's own pair is only captured on leaving it, so it may
      // be stale: null lets the rebuilt container adopt the live sizes.
      rebuilt.displaySizes = rowIndex === fileBrowser.selectedRowIndex ? null : container.displaySizes;
      structureShip.container[rowIndex] = rebuilt;
      updateRow(row, { name, traj: scan.structures.length, step: 1 });
      return rebuilt;
    }
  }
  const container = TrajectoryContainer.fromStructures(name, scan.structures);
  // Every point's energy came from the potential (model/dataSource.js).
  container.dataSource = potentialSource(potential);
  structureShip.container.push(container);
  const newRow = createRow({ name, traj: scan.structures.length, step: 1 });
  tbody.appendChild(newRow);
  state.computedRow = newRow;
  return container;
}

/** Show the frame behind plotted point `pointIndex`: its row (looked up at
 *  click time) at its step. */
function showFramePoint(pointIndex) {
  const point = state.framePoints?.[Number(pointIndex)];
  if (!point) return;
  const rowIndex = structureShip.container.indexOf(point.container);
  if (rowIndex < 0) return; // its row was deleted
  selectStructure(rowIndex, point.step);
}

/** Set the frames behind the plotted points (null: the points are no frames,
 *  e.g. a data file) and point the plot clicks at them — or unhook them. */
function setFramePoints(points, labels = null, match = 'frame') {
  state.framePoints = points?.length ? points : null;
  state.frameLabels = state.framePoints ? labels : null;
  state.pointMatch = match;
  const handler = state.framePoints ? showFramePoint : null;
  onEOSPointClick('ev-plot', handler);
  onEOSPointClick('pv-plot', handler);
}

/**
 * Feed a potential-computed scan (runEOSScan result, sorted by volume) into
 * the panel as if a file had been loaded. Computed data is already in
 * eV / GPa / Å³, so the unit selectors are reset to those (a leftover user
 * unit choice must not rescale calculator output). The dataset takes the
 * detectColumns shape so fitAndDisplay runs unchanged, the scan becomes a
 * file-browser row, and plot clicks map points to its frames. Exported
 * separately from the Compute button so tests can drive it with a synthetic
 * scan (no wasm). Resolves to the fit ({ pvResult, evResult }, see fitEOS),
 * or null when it could not run (the window says why).
 */
export async function ingestComputedScan(scan, { potential = general.atomisticPotential || 'nep', label = potentialLabel(potential) } = {}) {
  const container = document.getElementById('cvPanelBody-eos');
  if (!container) throw new Error('EOS panel is not built — expand it first.');
  if (!scan || !Array.isArray(scan.volumes) || scan.volumes.length < 3) {
    throw new Error('EOS scan needs at least 3 points to fit.');
  }

  state.units = { energy: 'eV', pressure: 'GPa', volume: 'Å³' };
  for (const [id, value] of [['#eosEnergyUnits', 'eV'], ['#eosPressureUnits', 'GPa'], ['#eosVolumeUnits', 'Å³']]) {
    const sel = container.querySelector(id);
    if (sel) sel.value = value;
  }

  state.originalColumnData = {
    volumes: [...scan.volumes],
    energies: [...scan.energies],
    pressures: [...scan.pressures],
    native: true,
    columnInfo: { p: 2, e: 1, v: 0, headers: null, hasHeaders: false, hasEnergy: true },
  };
  // A computed scan replaces a followed source.
  stopFollowing();
  const hasStructures = Array.isArray(scan.structures) && scan.structures.length === scan.volumes.length;
  // The scan's frames, as the row holds them: point k is frame k (the scan
  // arrives sorted by volume).
  const scanContainer = hasStructures ? registerScanRow(scan, potential) : null;
  setFramePoints(scanContainer ? Array.from({ length: scan.volumes.length }, (_, step) => ({ container: scanContainer, step })) : null,
    scanContainer ? scan.volumes.map((_, k) => `point ${k + 1} (frame ${k + 1})`) : null);

  state.sourceLabel = `computed with ${label}`;
  state.nAtoms = scan.structures?.[0]?.atoms?.length ?? null;
  setDataInfo(container, `Computed with ${label}: ${scan.volumes.length} points`
    + (state.framePoints ? ' — click a plot point to view its structure.' : ''));
  return fitAndDisplay(container);
}

/** The equation of state fits use now (an EOS_FORMS id). */
export function getEOSForm() {
  return eosFormChoice;
}

/** Make `id` the form fits use and show it in the select; true when it
 *  changed. Refits nothing. */
function pickForm(id) {
  if (!EOS_FORMS[id]) throw new Error(`Unknown equation of state "${id}" (one of ${Object.keys(EOS_FORMS).join(', ')}).`);
  const changed = id !== eosFormChoice;
  eosFormChoice = id;
  const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById(PANEL_BODY_ID)?.querySelector('#eosForm'));
  if (sel) sel.value = id;
  return changed;
}

/**
 * Pick the equation of state (an EOS_FORMS id), as the window's select does,
 * and refit what is shown in it: the dataset (keeping the plots window as
 * the user left it) and the reference data. Resolves when the refits are
 * done.
 * @param {string} id
 */
export async function setEOSForm(id) {
  const changed = pickForm(id);
  const body = builtBody();
  if (!changed || !body) return;
  const refits = [];
  if (state.originalColumnData) refits.push(fitAndDisplay(body, { openPlots: false }));
  if (state.referenceRawParsed) refits.push(refitReference(body, { quiet: true }));
  await Promise.all(refits);
}

/**
 * Compute an EOS scan of the selected structure with the active potential
 * and fit it in this window, as a loaded file would be: the Compute button
 * and the host's run_eos job both call this. Scan options as runEOSScan's
 * (by pressure, or by volume with volumeRangePct), plus `form` (an
 * EOS_FORMS id, picked in the window as its select does; default: the
 * window's). Resolves to { scan, fit, label, potential }; fit is null with
 * fewer than 3 points.
 * @param {any} options
 * @param {{ onProgress?: (text: string) => void, shouldStop?: () => boolean }} [hooks]
 */
export async function computeEOS(options, { onProgress = (_text) => {}, shouldStop = () => false } = {}) {
  const { form, ...scanOptions } = options ?? {};
  if (form !== undefined && !EOS_FORMS[form]) throw new Error(`Unknown equation of state "${form}".`);
  if (!fileBrowser.selectedStructure) throw new Error('no structure loaded.');
  const base = snapshotCurrentStructure();
  onProgress('Preparing calculator…');
  const { runner, potential } = await ensureActiveCalculator(onProgress);
  // The model as it is now: the label is read again for the result line.
  const label = potentialLabel(potential);
  const scan = await runEOSScan(runner, base, { ...scanOptions, onProgress, shouldStop });
  if (scan.volumes.length < 3) return { scan, fit: null, label, potential };
  // The window's body exists while it is folded, but its content is built on first open.
  if (!getPanel('eos')?.built) openPanel('eos');
  // Picked as the scan's data arrive (their fit is in this form); only the
  // reference data, if any, need a refit of their own.
  if (form !== undefined && pickForm(form) && state.referenceRawParsed && builtBody()) {
    refitReference(builtBody(), { quiet: true }).catch((error) => console.error(error));
  }
  const fit = await ingestComputedScan(scan, { potential, label });
  return { scan, fit, label, potential };
}

function runComputeFromPotential(container) {
  const q = (sel) => container.querySelector(sel);
  const nPoints = Math.max(3, Math.min(21, parseInt(q('#eosComputePoints').value, 10) || 7));
  // `|| default` would turn a typed 0 GPa into the default — check finiteness.
  const pMinRaw = parseFloat(q('#eosComputePMin').value);
  const pMaxRaw = parseFloat(q('#eosComputePMax').value);
  const pMinGPa = Number.isFinite(pMinRaw) ? pMinRaw : -2;
  const pMaxGPa = Number.isFinite(pMaxRaw) ? pMaxRaw : 20;
  const fmaxTol = parseFloat(q('#eosComputeFmax').value) || 0.01;
  const maxSteps = Math.max(1, parseInt(q('#eosComputeMaxSteps').value, 10) || 200);

  if (pMinGPa >= pMaxGPa) {
    setComputeStatus(container, 'Error: P min must be below P max.');
    return;
  }
  try {
    startJob('eos', async (job) => {
      let computed;
      try {
        computed = await computeEOS({ nPoints, pMinGPa, pMaxGPa, fmaxTol, maxSteps }, {
          onProgress: (text) => { job.progress = { text }; setComputeStatus(container, text); },
          shouldStop: () => job.cancelled,
        });
      } catch (error) {
        // Everything the scan can throw (unsupported element, calculator init
        // failure, …) surfaces here, not just on the console.
        setComputeStatus(container, `Error: ${error.message || String(error)}`);
        console.error(error);
        throw error;
      }
      const { scan, fit, potential } = computed;
      if (scan.volumes.length < 3) {
        setComputeStatus(container, `Stopped — only ${scan.volumes.length} point(s) computed, need 3 to fit.`);
      } else {
        const unconverged = scan.converged.filter((c) => !c).length;
        const convergedNote = unconverged ? ` (${unconverged} did not converge)` : '';
        setComputeStatus(container, scan.stopped
          ? `Stopped — fitted the ${scan.volumes.length} completed points${convergedNote}.`
          : `Computed ${scan.volumes.length} points${convergedNote}.`);
      }
      return eosJobResult(scan, fit, false, potential);
    });
  } catch (error) {
    setComputeStatus(container, `Error: ${error.message || String(error)}`);
  }
}

// ---- from loaded structures ---------------------------------------------------

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The set "Fit structures" would fit now: the user's pick when it has
 *  points, else ('auto') the checked rows when any are ticked, else the
 *  selected trajectory. null when neither has anything. */
function structSourceNow() {
  const hasTrajectory = !!selectedTrajectoryContainer();
  const nChecked = checkedStructurePoints().length;
  if (structSourceChoice === 'trajectory') return hasTrajectory ? 'trajectory' : null;
  if (structSourceChoice === 'selected') return 'selected';
  if (nChecked > 0) return 'selected';
  return hasTrajectory ? 'trajectory' : 'selected';
}

/** The followed source's points, in source order (null: its trajectory row
 *  is gone). */
/** Fewest points an EOS fit takes (eosDatasetFromSeries's default). */
const MIN_EOS_POINTS = 3;

function followPoints(follow) {
  if (follow.source === 'trajectory') {
    // The trajectory source follows the selection, like Lattice Analysis:
    // selecting another trajectory refits to it. A selected single-frame
    // row is no trajectory: the fit stays on the last one (if still loaded).
    // Nor is one with fewer frames than a fit takes (a 2-step relaxation):
    // the fit stays, and the window warns (follow.tooShort, see
    // showTooShortWarning). Nor an EOS trajectory (Create EOS trajectory,
    // which selects the row it makes): its frames are fitted points, and it
    // shows its own saved fit (Show saved EOS).
    const candidate = selectedTrajectoryContainer();
    const selected = candidate?.eos ? null : candidate;
    follow.tooShort = null;
    if (selected && selected.structures.length >= MIN_EOS_POINTS) follow.container = selected;
    else if (selected && selected !== follow.container) follow.tooShort = selected;
    return structureShip.container.includes(follow.container) ? trajectoryPoints(follow.container) : null;
  }
  return checkedStructurePoints({ frame: follow.frame });
}

// The status under a "too few structures" warning, put back when the
// selection moves on without a refit.
let statusBeforeWarning = null;

/** Warn while a followed trajectory source has a too-short trajectory
 *  selected (the fit shown stays the previous one's); clear it after. */
function showTooShortWarning(body, follow) {
  const short = follow.tooShort;
  if (short) {
    if (statusBeforeWarning === null) statusBeforeWarning = statusText;
    const name = trajectoryPoints(short)[0]?.name ?? short.fileName ?? 'The selected trajectory';
    const n = short.structures.length;
    setStatus(body, `Too few structures available: ${name} has only ${plural(n, 'frame')}, and an EOS fit needs ${MIN_EOS_POINTS} or more. `
      + `The fit shown is still of ${follow.container?.fileName ?? 'the previous trajectory'}.`);
  } else if (statusBeforeWarning !== null) {
    setStatus(body, statusBeforeWarning);
    statusBeforeWarning = null;
  }
}

/** Hover label of a point: the row name, with the frame when the row has
 *  several (a trajectory source's points are all frames of one row). */
function pointLabel(point, source) {
  if (source === 'trajectory') return `frame ${point.step + 1}`;
  return point.container.structures.length > 1 ? `${point.name} · frame ${point.step + 1}` : point.name;
}

/** What a set of points and their numbers fit to: refit only when it moves.
 *  Rows by their identity, not their place: the same file deleted and loaded
 *  again lands at the same index with the same numbers, but the fit must
 *  move to the new row (its plot clicks, its frames). */
function followKeyOf(points, series) {
  return JSON.stringify([
    points.map((p) => [compareIdOf(p.container), p.step]),
    series.volume, series.energy, series.pressure,
  ]);
}

/** The "From loaded structures" line: what the fit follows, or what Fit
 *  structures would take. */
function updateStructControls() {
  const body = document.getElementById(PANEL_BODY_ID);
  const sourceSel = /** @type {HTMLSelectElement|null} */ (body?.querySelector('#eosStructSource'));
  if (!sourceSel) return;
  const nChecked = checkedStructurePoints().length;
  const trajectory = selectedTrajectoryContainer();
  const selectedOpt = sourceSel.querySelector('option[value="selected"]');
  selectedOpt.textContent = `Checked structures (${nChecked})`;
  const trajOpt = sourceSel.querySelector('option[value="trajectory"]');
  trajOpt.textContent = trajectory ? `Selected trajectory (${trajectory.structures.length} frames)` : 'Selected trajectory';
  trajOpt.disabled = !trajectory && state.follow?.source !== 'trajectory';
  sourceSel.value = state.follow?.source ?? structSourceNow() ?? 'selected';
  const frameSel = /** @type {HTMLSelectElement|null} */ (body.querySelector('#eosStructFrame'));
  if (frameSel) {
    frameSel.value = structFrameChoice;
    frameSel.disabled = sourceSel.value === 'trajectory';
  }
  const fitBtn = body.querySelector('#eosStructFitBtn');
  if (fitBtn) fitBtn.textContent = state.follow ? 'Refit structures' : 'Fit structures';
  // The selected row is an EOS trajectory: its saved fit can be shown.
  const storedBtn = /** @type {HTMLButtonElement|null} */ (body.querySelector('#eosShowStoredBtn'));
  if (storedBtn) {
    const selected = structureShip.container[fileBrowser.selectedRowIndex];
    storedBtn.hidden = !eosRecordToFit(selected?.eos, selected?.frameCount ?? 0);
  }
  // Rows came or went: the Compare list follows.
  renderCompare(body);
}

/** The data line for a fit of loaded structures. */
function structureInfo(follow, nPoints, notes, fitted = true) {
  const what = follow.source === 'trajectory'
    ? `${follow.container?.fileName ?? 'trajectory'}: ${plural(nPoints, 'frame')} (follows the selected trajectory).`
    : `${plural(nPoints, 'checked structure')}, each at its ${follow.frame} frame (follows the ticks in the Files window).`;
  return [what, ...notes, ...(fitted && nPoints ? ['Click a plot point to view its structure.'] : [])].join(' ');
}

/**
 * Fit the followed loaded-structures source (state.follow) — read every
 * point's volume, energy and pressure from its frame, build the dataset
 * (eos/eosPoints.js) and fit it like a loaded file. `explicit` (the Fit
 * button) opens the plots window and always refits; a follow-up refit
 * (`explicit` false) runs only when the points or their numbers changed,
 * and otherwise just moves the shown-point ring. Resolves to the fit, or
 * null when nothing was fitted (the window says why).
 */
async function fitFromStructures({ explicit = false } = {}) {
  const follow = state.follow;
  const body = builtBody();
  if (!follow || !body) return null;
  const token = ++structToken;
  const points = followPoints(follow);
  if (explicit) statusBeforeWarning = null; // the fit below writes its own status
  else showTooShortWarning(body, follow);
  if (!points) {
    // The followed trajectory's row was deleted and no other trajectory is
    // selected: keep its fit until one is, saying its row is gone (the line
    // went on saying it followed it, its points clickable). With nothing
    // fitted (no energies or stresses) nothing of it stays: the window named
    // the deleted row, "nothing to fit", for good.
    const name = follow.container?.fileName ?? 'The trajectory';
    if (state.framePoints) {
      setDataInfo(body, `${name} was deleted: its fit stays until another trajectory is selected.`);
    } else {
      setDataInfo(body, '');
      setStatus(body, 'The trajectory is no longer loaded: select one in the Files window.');
    }
    if (explicit) setStatus(body, 'The trajectory is no longer loaded: select one in the Files window.');
    return null;
  }
  const series = await latticePointSeries(points);
  if (token !== structToken || state.follow !== follow) return null; // superseded
  // Notes and errors name rows (what one unticks), or frames of the trajectory.
  const names = points.map((p) => (follow.source === 'trajectory' ? `frame ${p.step + 1}` : p.name));
  const dataset = eosDatasetFromSeries(series, { names });
  const key = followKeyOf(points, series);
  if (!explicit && key === state.followKey) {
    // The same points and numbers: no refit. A row renamed since changes
    // only the labels (plot hovers, copied points, the data line).
    if (!dataset.error && state.framePoints?.length === dataset.order.length) {
      const used = dataset.order.map((i) => points[i]);
      state.frameLabels = used.map((p) => pointLabel(p, follow.source));
      setDataInfo(body, structureInfo(follow, used.length, dataset.notes));
      state.sourceLabel = sourceLabelOf(follow, used.length);
    }
    safeRedraw('ev-plot');
    safeRedraw('pv-plot');
    return null;
  }
  state.followKey = key;
  if (dataset.error) {
    // Nothing fittable now (too few rows ticked, no energies or stresses):
    // the previous fit belongs to other points, so it goes. Following goes
    // on — ticking more rows fits again.
    fitGeneration += 1;
    state.originalColumnData = null;
    state.volumes = null;
    setFramePoints(null);
    await clearShownFit(body);
    const hint = follow.source === 'selected' && dataset.order.length < 3
      ? ' Tick the structures to fit in the Files window (3 or more).' : '';
    setDataInfo(body, structureInfo(follow, dataset.order.length, dataset.notes, false));
    setStatus(body, `${dataset.error}${hint}`);
    return null;
  }

  // native: in Å³ / eV / GPa already — the unit selectors (and state.units,
  // which mirrors them for the next data file) are left alone.
  state.originalColumnData = {
    volumes: dataset.volumes,
    energies: dataset.energies,
    pressures: dataset.pressures,
    native: true,
    columnInfo: { p: 2, e: 1, v: 0, headers: null, hasHeaders: false, hasEnergy: !!dataset.energies },
  };
  const used = dataset.order.map((i) => points[i]);
  state.nAtoms = dataset.order.map((i) => series.nAtoms[i]).find(Number.isFinite) ?? null;
  setFramePoints(used.map(({ container, step }) => ({ container, step })),
    used.map((p) => pointLabel(p, follow.source)),
    follow.source === 'selected' ? 'row' : 'frame');
  setDataInfo(body, structureInfo(follow, used.length, dataset.notes));
  state.sourceLabel = sourceLabelOf(follow, used.length);
  return fitAndDisplay(body, { openPlots: explicit });
}

/** Where a fit of loaded structures came from, as an EOS record says it. */
function sourceLabelOf(follow, nPoints) {
  return follow.source === 'trajectory'
    ? `frames of ${follow.container?.fileName ?? 'a trajectory'}`
    : `${nPoints} checked structures, each at its ${follow.frame} frame`;
}

/** The Fit structures button: start following the chosen set and fit it. */
function startFollowing() {
  const body = builtBody();
  if (!body) return Promise.resolve(null);
  const source = structSourceNow();
  // "Selected trajectory" with none selected (structSourceNow gives null):
  // say so, rather than fitting the ticked rows instead.
  if (source === null || (source === 'trajectory' && !selectedTrajectoryContainer())) {
    setStatus(body, 'Select a trajectory (a file with 2+ frames) in the Files window first.');
    return Promise.resolve(null);
  }
  state.follow = {
    source,
    frame: structFrameChoice,
    container: source === 'trajectory' ? selectedTrajectoryContainer() : null,
  };
  state.followKey = null;
  updateStructControls();
  return fitFromStructures({ explicit: true });
}

/** A file or a computed scan took over: the fit no longer follows. */
function stopFollowing() {
  state.follow = null;
  state.followKey = null;
  structToken += 1;
  updateStructControls();
}

function safeFitFromStructures(options) {
  fitFromStructures(options).catch((error) => {
    const body = builtBody();
    if (body) setStatus(body, `Error: ${error.message}`);
    console.error(error);
  });
}

// A followed source refits when its points change: a row ticked or unticked,
// a step box edited (frame 'shown'), a row moved or deleted, a trajectory
// that grew. Debounced — a scrubbed step box fires on every frame — and
// cheap when nothing changed (fitFromStructures compares the numbers and
// then only moves the shown-point ring). Registered once at module load,
// like Lattice Analysis's: the Files table body is rebuilt by the file
// browser, and the follow must go on while this window is folded.
let followTimer = 0;
function scheduleFollowRefresh(delay = 250) {
  updateStructControls();
  if (!state.follow) return;
  clearTimeout(followTimer);
  followTimer = window.setTimeout(() => safeFitFromStructures({ explicit: false }), delay);
}
document.addEventListener('change', (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') return;
  if (!target.closest('#objectTable tbody')) return;
  scheduleFollowRefresh();
});
document.addEventListener('input', (e) => {
  const target = /** @type {HTMLElement} */ (e.target);
  if (!(target instanceof HTMLInputElement) || target.type !== 'number') return;
  if (!target.closest('#objectTable tbody')) return;
  scheduleFollowRefresh();
});
onRowOrderChange(() => scheduleFollowRefresh());
// A renamed row: the fit's labels, the Compare list and the legends follow
// (no refit — the numbers are the same).
onRowRename(() => {
  scheduleFollowRefresh();
  if (!state.follow && compare.checked.size) {
    safeRedraw('ev-plot');
    safeRedraw('pv-plot');
  }
});
// A selection settled (row click, step change, a plot click): the ring moves
// to the frame on screen, and a followed source re-reads its points.
// ---- a selected row with a saved EOS ----------------------------------------

/** The selected Files row when it carries a saved EOS, else null. */
function selectedSavedRow() {
  const row = structureShip.container[fileBrowser.selectedRowIndex];
  return row && savedFitOf(row) ? row : null;
}

// The row the start-up restore of kept structures selected (?experimental)
// is not the user's pick: its saved EOS does not take the window until the
// selection has moved once (then selecting it, or any saved row, does).
let movedSinceRestore = false;
function heldByRestore(row) {
  if (isRestoringKeptStructures()) return true;
  return row === keptRestoreSelection() && !movedSinceRestore;
}
/** The row whose saved EOS is being put up (showStoredEOS is async). */
let showingSaved = null;
// Deleting a row selects the last one (FileBrowswerPanel.js): that selection
// is not the user's pick either, and must not swap the fit shown (whose row,
// if it was the one deleted, just lost its Compare mark).
let lastRowCount = structureShip.container.length;
/** The selection now on screen came with a deletion (until the next one). */
let selectedByDeletion = false;

/**
 * A row with a saved EOS is selected (or the window opens on one): show its
 * fit. While the window shows nothing, or another row's saved EOS, it
 * replaces it at once; while it shows a fit of the user's own (a data file,
 * loaded structures, a computed scan — also while it is being fitted), that
 * fit stays and the status line offers this row's saved EOS in one click.
 * A closed window waits until it is opened. A selection that came with a
 * deletion takes over nothing until the window is opened again (`opening`).
 * @param {{opening?: boolean}} [options]
 */
function followSavedSelection({ opening = false } = {}) {
  const row = selectedSavedRow();
  const body = builtBody();
  if (!row || !body || !isPanelActive('eos') || heldByRestore(row)) return;
  if (selectedByDeletion && !opening) return;
  if (row === state.savedRow || row === showingSaved) return;
  const ownFit = !state.savedRow && (fitRunning || !!(state.evResult || state.pvResult));
  if (ownFit) {
    if (statusOffer !== row) {
      setStatus(body, `${row.fileName ?? 'This row'} has a saved EOS; the fit shown stays.`, row);
    }
    return;
  }
  showingSaved = row;
  showStoredEOS(row).catch((error) => {
    setStatus(body, `Error: ${error.message}`);
    console.error(error);
  }).finally(() => { if (showingSaved === row) showingSaved = null; });
}

/** The EOS window was opened (expanded): a selected saved row shows. */
export function eosWindowOpened() {
  setTimeout(() => followSavedSelection({ opening: true }), 0);
}

onActiveStructureChange(() => {
  const selectedRow = structureShip.container[fileBrowser.selectedRowIndex];
  const restored = keptRestoreSelection();
  if (restored && selectedRow !== restored && !isRestoringKeptStructures()) movedSinceRestore = true;
  selectedByDeletion = structureShip.container.length < lastRowCount;
  lastRowCount = structureShip.container.length;
  // A row with a saved EOS shows it (or is offered, see followSavedSelection)
  // — when the user selected it, not when a deletion did.
  followSavedSelection();
  // The source counts and "Show saved EOS" follow the selected row; Create
  // EOS trajectory turns off once a fitted row is gone.
  updateStructControls();
  updateTrajectoryButton(builtBody());
  if (state.follow) {
    scheduleFollowRefresh();
  } else if (state.framePoints || compare.checked.size) {
    // The ring moves; a compared row that was deleted leaves the plots.
    safeRedraw('ev-plot');
    safeRedraw('pv-plot');
  }
});

// ---- checks: warnings, outliers, jumps ------------------------------------------

/** Whether the EOS window ignores the checks' warnings (its "Ignore
 *  warnings" switch): no marks on the plots, no Checks list. */
export function getIgnoreWarnings() {
  return ignoreWarnings;
}

/** Switch "Ignore warnings": hide or show the Checks list and the plots'
 *  marks (the checks themselves keep running). */
export function setIgnoreWarnings(on) {
  ignoreWarnings = !!on;
  const input = /** @type {HTMLInputElement|null} */ (builtBody()?.querySelector('#eosIgnoreWarnings'));
  if (input) input.checked = ignoreWarnings;
  renderChecks();
  updateUntestedStatus();
  safeRedraw('ev-plot');
  safeRedraw('pv-plot');
}

function clearChecks() {
  checkGeneration += 1;
  state.checks = null;
  state.structureChecks = null;
  state.checksRunning = false;
  state.branchView = false;
  renderChecks();
}

/** Atoms per cell of a container's first frame, or null. */
function atomCountOf(container) {
  const ph = container?.store?.getFramePhysics?.(0);
  if (ph && typeof ph.then !== 'function' && Array.isArray(ph.elements)) return ph.elements.length;
  const s = container?.structures?.[0];
  return Array.isArray(s?.atoms) ? s.atoms.length : null;
}

/** What point k (volume order) is, for a check's message. */
function pointName(k) {
  const label = state.frameLabels?.[k];
  const v = state.volumes?.[k];
  const at = Number.isFinite(v) ? `V = ${v.toFixed(2)} Å³` : '';
  return label ? `${label} (${at})` : `the point at ${at}`;
}

/** The marks the checks put on the plots: points that do not fit, and the
 *  volume gaps of a jump, a volume step or a structural change. */
function checkMarks() {
  const c = state.checks;
  if (!c || c.error || ignoreWarnings) return null;
  const outliers = [...new Set((c.outliers?.points ?? []).map((p) => p.index))];
  const bands = [];
  if (c.transition?.found) bands.push(c.transition.volumes);
  else for (const step of c.steps ?? []) bands.push(step.volumes);
  const sc = state.structureChecks;
  const vol = (k) => state.volumes[k];
  for (const ch of sc?.spaceGroups?.changes ?? []) bands.push([vol(ch.between[0]), vol(ch.between[1])]);
  for (const st of sc?.cellSteps ?? []) bands.push([vol(st.between[0]), vol(st.between[1])]);
  // Only bands of these points (checks of other points never draw).
  for (let i = bands.length - 1; i >= 0; i--) if (!bands[i]?.every(Number.isFinite)) bands.splice(i, 1);
  const seen = new Set();
  const unique = bands.filter((b) => {
    const key = b.map((x) => x.toFixed(6)).join(':');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return outliers.length || unique.length ? { outliers, bands: unique } : null;
}

/** The two branches of a found transition, as eosPlots.js draws them. */
function branchCurves() {
  const t = state.checks?.transition;
  if (!t?.found) return null;
  const vols = (idx) => idx.map((i) => state.volumes[i]);
  return [['low_volume', 'Low-volume branch'], ['high_volume', 'High-volume branch']].map(([key, name]) => {
    const fit = t.branches[key];
    const v = vols(t.split[key]);
    const ok = (r) => r && !['error', 'not-converged'].includes(r.failed) && r.params.every(Number.isFinite);
    return {
      name,
      range: [Math.min(...v), Math.max(...v)],
      ev: ok(fit.energy_volume) ? fit.energy_volume.params : null,
      pv: ok(fit.pressure_volume) ? fit.pressure_volume.params : null,
    };
  });
}

/** Space groups (three tolerances) and cell-shape steps of the fitted
 *  structures, in volume order (eos/eosStructureChecks.js). */
async function structureChecksFor(points) {
  const series = await latticePointSeries(points);
  const cellSteps = cellShapeSteps(series);
  let spaceGroups = null;
  try {
    const moyo = await import('./BackendPanel/MoyoWASM.js');
    const { hallEntry } = await import('./BackendPanel/hallSymbols.js');
    await moyo.ensureMoyoReady();
    const groups = [];
    for (const p of points) {
      const frame = await Promise.resolve(p.container.frameAtDetached(p.step));
      groups.push(SPACEGROUP_TOLERANCES.map((tolerance) => {
        try {
          const { dataset } = moyo.moyoDataset(frame, tolerance);
          return { number: dataset.number, hm: hallEntry(dataset.hall_number)?.hm ?? String(dataset.number) };
        } catch {
          return null;
        }
      }));
    }
    spaceGroups = spaceGroupChanges(groups);
  } catch (error) {
    console.warn('Space groups for the EOS checks failed:', error);
  }
  return { cellSteps, spaceGroups };
}

/**
 * Check the shown fit (eos_analysis.py analyze_eos, in the fit's form): the
 * parameter warnings always; the points that do not fit and a jump (two
 * branches) up to JUMP_CHECK_MAX points, or when `jumps` is true; and, for
 * points that are structures, their space groups and cell shapes. Runs
 * behind the shown fit: the results land in the Checks list and as marks
 * on the plots. Resolves when done (or superseded).
 * @param {{jumps?: boolean}} [options]
 */
export async function runChecks({ jumps } = {}) {
  const generation = ++checkGeneration;
  const fitGen = fitGeneration;
  state.checks = null;
  state.structureChecks = null;
  state.branchView = false;
  if (!state.volumes?.length || !(state.pvResult || state.evResult)) {
    renderChecks();
    return;
  }
  const n = state.volumes.length;
  const doJumps = jumps ?? n <= JUMP_CHECK_MAX;
  state.checksRunning = true;
  renderChecks();
  const form = state.evResult?.form ?? state.pvResult?.form ?? eosFormChoice;
  const points = state.framePoints?.length === n ? state.framePoints.slice() : null;
  try {
    const [analysis, structural] = await Promise.all([
      analyzeEOS(state.volumes, state.energies, state.pressures, { form, nAtoms: state.nAtoms, jumps: doJumps }),
      points ? structureChecksFor(points) : Promise.resolve(null),
    ]);
    if (generation !== checkGeneration) return;
    if (fitGen !== fitGeneration) {
      // Its fit was replaced or reset meanwhile, and no newer run started:
      // take down "Checking the fit…" (the next fit's run brings its own).
      state.checksRunning = false;
      renderChecks();
      return;
    }
    state.checks = analysis ? { ...analysis, jumpsSkipped: !doJumps } : { error: 'The checks could not run (details in the browser console).' };
    state.structureChecks = structural;
  } catch (error) {
    if (generation !== checkGeneration) return;
    state.checks = { error: error.message || String(error) };
  } finally {
    if (generation === checkGeneration) state.checksRunning = false;
  }
  renderChecks();
  updateUntestedStatus();
  safeRedraw('ev-plot');
  safeRedraw('pv-plot');
}

/** What the checks could not test, in a sentence for the status line, or ''. */
function untestedSentence(c) {
  if (!c || c.error) return '';
  if (c.jumpsSkipped) return `Outliers and jumps not tested yet (${c.n_points} points): press Check for jumps.`;
  const parts = [];
  if (!c.outliers?.checked && Number.isInteger(c.outliers?.needed)) parts.push(`outliers (needs ${c.outliers.needed})`);
  if (!c.transition?.checked && Number.isInteger(c.transition?.needed)) parts.push(`jumps (needs ${c.transition.needed})`);
  return parts.length ? `Too few points to test for ${parts.join(' or ')}.` : '';
}

/** The fit's status line, plus what was not tested — while it is still the
 *  fit's (a later message, e.g. a created trajectory, stays). */
function updateUntestedStatus() {
  const body = builtBody();
  if (!body || lastFitStatus === null || !statusText.startsWith(lastFitStatus)) return;
  const extra = ignoreWarnings ? '' : untestedSentence(state.checks);
  setStatus(body, extra ? `${lastFitStatus} ${extra}` : lastFitStatus);
}

/** The checks' findings as list items: {kind: 'warn' | 'note' | 'ok', text}. */
function checkItems() {
  const c = state.checks;
  if (!c) return [];
  if (c.error) return [{ kind: 'warn', text: c.error }];
  const items = [];
  const quantityName = { energy: 'energy', pressure: 'pressure' };
  const t = c.transition ?? {};
  if (t.found) {
    const [a, b] = t.between.map((i) => pointName(i));
    let text = `Two branches, a jump between ${a} and ${b}: two EOS branches predict the points `
      + `${t.improvement >= 100 ? '100+' : t.improvement.toFixed(0)}× better than one curve.`;
    if (Number.isFinite(t.pressure)) {
      text += t.pressure_method === 'enthalpy'
        ? ` The branches' enthalpies cross at ${t.pressure.toFixed(2)} GPa`
        : ` The jump lies between the two points' pressures, about ${t.pressure.toFixed(2)} GPa`;
      text += Number.isFinite(t.delta_volume) ? `, with a volume collapse of ${t.delta_volume.toFixed(2)} Å³.` : '.';
    }
    items.push({ kind: 'warn', text, transition: true });
  }
  for (const p of c.outliers?.points ?? []) {
    items.push({
      kind: 'warn',
      text: `${pointName(p.index)} does not fit${p.branch ? ' its branch' : ''}: left out, its ${quantityName[p.quantity]} `
        + `misses the curve by ${p.score.toFixed(1)}× the scatter (a failed relaxation, or another phase?).`,
    });
  }
  if (!t.found) {
    // A step next to a point already flagged is that point, said once.
    const flagged = new Set((c.outliers?.points ?? []).map((p) => p.index));
    for (const step of c.steps ?? []) {
      if (step.between.some((i) => flagged.has(i))) continue;
      items.push({
        kind: 'warn',
        text: `The volume step between ${pointName(step.between[0])} and ${pointName(step.between[1])} is `
          + `${step.ratio.toFixed(0)}× what the compressibility predicts for its pressure step: a jump?`,
      });
    }
  }
  const params = (c.warnings ?? []).filter((w) => w.code !== 'TRANSITION'); // the jump is said above
  if (t.found && params.length) {
    // One curve across a jump has meaningless parameters: their warnings
    // follow from the jump, so they fold into one note.
    items.push({
      kind: 'note',
      text: `The single curve's parameters are not meaningful across the jump (${params.length} warning${params.length === 1 ? '' : 's'} `
        + 'about them left out); Fit two branches shows each branch\'s.',
    });
  } else {
    // The same warning from both fits, said once.
    const byText = new Map();
    for (const w of params) {
      const rest = w.fit ? w.message.slice(w.fit.length + 2) : w.message;
      const key = `${w.code}|${rest}`;
      if (byText.has(key)) byText.get(key).fits.push(w.fit);
      else byText.set(key, { fits: [w.fit], rest, message: w.message });
    }
    for (const { fits, rest, message } of byText.values()) {
      items.push({ kind: 'warn', text: fits.length > 1 ? `${fits.join(' and ')}: ${rest}` : message });
    }
  }
  const sc = state.structureChecks;
  for (const ch of sc?.spaceGroups?.changes ?? []) {
    items.push({
      kind: 'warn', structural: true,
      text: `The space group changes between ${pointName(ch.between[0])} (${ch.from.hm}, ${ch.from.number}) and `
        + `${pointName(ch.between[1])} (${ch.to.hm}, ${ch.to.number}), at all three tolerances (0.001–0.1 Å).`,
    });
  }
  const sensitive = sc?.spaceGroups?.sensitive ?? [];
  if (sensitive.length) {
    const first = sensitive[0];
    const groupsText = first.groups.map((g, i) => `${g.number} at ${SPACEGROUP_TOLERANCES[i]} Å`).join(', ');
    items.push({
      kind: 'note',
      text: `The space group of ${pointName(first.index)}${sensitive.length > 1 ? ` and ${sensitive.length - 1} more point(s)` : ''} `
        + `depends on the tolerance (${groupsText}): not counted as a change.`,
    });
  }
  for (const st of sc?.cellSteps ?? []) {
    const fmt = (v) => (st.unit === '°' ? `${v.toFixed(2)}°` : v.toFixed(4));
    items.push({
      kind: 'warn', structural: true,
      text: `${st.label} jumps between ${pointName(st.between[0])} and ${pointName(st.between[1])} `
        + `(${fmt(st.from)} → ${fmt(st.to)}, ${Number.isFinite(st.ratio) && st.ratio < 100 ? `${st.ratio.toFixed(0)}×` : '100+×'} the typical step).`,
    });
  }
  if (c.jumpsSkipped) {
    items.push({ kind: 'note', skipped: true, text: `The outlier and jump checks wait for a click with ${c.n_points} points (they refit the curve about ${c.n_points * 3} times).` });
  } else {
    if (!c.outliers?.checked && c.outliers?.reason) items.push({ kind: 'note', text: `Not tested for outliers: ${c.outliers.reason}.` });
    if (!t.checked && t.reason) items.push({ kind: 'note', text: `Not tested for jumps: ${t.reason}.` });
  }
  if (!items.some((i) => i.kind === 'warn')) {
    items.unshift({ kind: 'ok', text: `No outliers, jumps or unusual parameters (${c.n_points} points).` });
  }
  return items;
}

/** A parameter with its error, for the two-branch table. */
function branchParam(r, key, digits = 3) {
  const i = (r?.params?.length === 4 ? ['E0', 'V0', 'K0', 'K0Prime'] : ['V0', 'K0', 'K0Prime']).indexOf(key);
  if (!r || i < 0 || !Number.isFinite(r.params[i])) return '–';
  if (r.fixed?.[i]) return `${r.params[i]} (fixed)`;
  const err = r.errors?.[i];
  return Number.isFinite(err) ? `${r.params[i].toFixed(digits)} ± ${err.toFixed(digits)}` : r.params[i].toFixed(digits);
}

/** Fill the Checks list (and the two-branch table when shown). */
function renderChecks() {
  const body = builtBody();
  const box = /** @type {HTMLElement|null} */ (body?.querySelector('.eos-checks'));
  if (!box) return;
  box.replaceChildren();
  box.hidden = ignoreWarnings;
  if (ignoreWarnings) return;
  const add = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    box.appendChild(el);
    return el;
  };
  const head = add('h4', 'eos-checks-title', 'Checks');
  head.title = 'Each point predicted by a fit to the others (flagged at 4× the scatter, more with few points, never less than 1 meV/atom or 0.1 GPa); '
    + 'two EOS branches against one curve (needs 5 points per branch for P–V, 6 for E–V); K₀ up to 500 GPa, K₀′ 1–12, '
    + 'at most 30 % volume loss from 0 to 10 GPa; space groups at 0.001, 0.01 and 0.1 Å; cell-shape steps.';
  if (state.checksRunning) {
    add('div', 'eos-check eos-check-note', 'Checking the fit for outliers and jumps…');
    return;
  }
  if (!state.checks) return;
  const items = checkItems();
  const list = add('ul', 'eos-check-list');
  for (const item of items) {
    const li = document.createElement('li');
    li.className = `eos-check eos-check-${item.kind}`;
    li.textContent = item.text;
    list.appendChild(li);
  }
  const actions = add('div', 'eos-primary-actions-row eos-check-actions');
  const button = (id, text, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.className = 'eos-pane-btn';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', onClick);
    actions.appendChild(b);
  };
  if (items.some((i) => i.skipped)) {
    button('eosRunJumpsBtn', 'Check for jumps', 'Run the outlier and jump checks on all points', () => {
      runChecks({ jumps: true }).catch((error) => console.error(error));
    });
  }
  // Anything flagged: the structures may show it.
  if (state.framePoints?.length === state.volumes?.length && items.some((i) => i.kind === 'warn')) {
    button('eosShowLatticeBtn', 'Show in Lattice Analysis',
      'Open Lattice Analysis on the same structures, to see how their cell changes across the flagged points', () => {
        showPointsInLatticeAnalysis({
          points: state.framePoints, labels: state.frameLabels ?? [],
          sortBy: state.pressures ? 'pressure' : 'volume',
        });
      });
  }
  const t = state.checks.transition;
  if (t?.found && !state.branchView) {
    button('eosFitBranchesBtn', 'Fit two branches', 'Show the two branches\' fits and where they meet', () => {
      state.branchView = true;
      renderChecks();
      safeRedraw('ev-plot');
      safeRedraw('pv-plot');
    });
  }
  if (t?.found && state.branchView) {
    const table = document.createElement('table');
    table.className = 'result-table eos-result-table eos-branch-table';
    const branches = [t.branches.low_volume, t.branches.high_volume];
    const fitOf = (b) => b.energy_volume ?? b.pressure_volume;
    const rows = [
      ['', 'Low volume', 'High volume'],
      ['V₀ (Å³)', ...branches.map((b) => branchParam(fitOf(b), 'V0'))],
      ['K₀ (GPa)', ...branches.map((b) => branchParam(fitOf(b), 'K0', 2))],
      ['K₀′', ...branches.map((b) => branchParam(fitOf(b), 'K0Prime'))],
      ...(branches[0].energy_volume ? [['E₀ (eV)', ...branches.map((b) => branchParam(b.energy_volume, 'E0', 4))]] : []),
      ['Points', String(t.split.low_volume.length), String(t.split.high_volume.length)],
    ];
    rows.forEach((cells, r) => {
      const tr = document.createElement('tr');
      for (const text of cells) {
        const cell = document.createElement(r === 0 ? 'th' : 'td');
        cell.textContent = text;
        tr.appendChild(cell);
      }
      table.appendChild(tr);
    });
    const branchHead = document.createElement('div');
    branchHead.className = 'eos-block-head';
    branchHead.innerHTML = '<h4>Two branches</h4><button type="button" class="eos-copy-btn" data-eos-copy="branches" '
      + 'title="Copy both branches\' fits, the transition pressure and the volume collapse">⧉</button>';
    box.insertBefore(branchHead, actions);
    box.insertBefore(table, actions);
    const note = document.createElement('div');
    note.className = 'eos-fit-stats eos-branch-note';
    note.textContent = (Number.isFinite(t.pressure)
      ? (t.pressure_method === 'enthalpy'
        ? `Transition pressure ≈ ${t.pressure.toFixed(2)} GPa, where the branches' enthalpies cross`
        : `Transition between the neighbouring points' pressures, ≈ ${t.pressure.toFixed(2)} GPa`)
        + (Number.isFinite(t.delta_volume) ? `; volume collapse ${t.delta_volume.toFixed(2)} Å³.` : '.')
      : 'The branches\' enthalpies do not cross in the range of the points.')
      + ' A relaxation series that starts each point from the previous one can stay on a branch past the '
      + 'transition (hysteresis): the jump in the points is where the run switched, the enthalpy crossing the equilibrium.';
    box.insertBefore(note, actions);
    button('eosOneFitBtn', 'Back to one fit', 'Hide the two branches', () => {
      state.branchView = false;
      renderChecks();
      safeRedraw('ev-plot');
      safeRedraw('pv-plot');
    });
  }
}

// ---- Compare EOS: saved fits over the fit shown -----------------------------------

/** Text as HTML text (the Compare list and table show row names). */
function escapeHtml(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** The fit an EOS trajectory row carries (its EOS record), or null. */
function savedFitOf(container) {
  return eosRecordToFit(container?.eos, container?.frameCount ?? container?.structures?.length ?? 0);
}

/** The Files rows that carry a saved EOS, in table order. */
function savedEOSRows() {
  return structureShip.container.filter((c) => c && savedFitOf(c));
}

/** The ticked saved fits still loaded: { container, fit, name, color, nAtoms }
 *  (a row deleted since is dropped, with its colour). */
function compareEntries() {
  const rows = new Set(savedEOSRows());
  for (const c of [...compare.checked]) {
    if (!rows.has(c)) {
      compare.checked.delete(c);
      compare.colors.delete(c);
    }
  }
  // The row whose saved EOS is the fit shown is drawn once, as that fit: no
  // overlay of it on top (it stays ticked, and comes back as an overlay
  // when another fit takes over).
  const shown = shownSavedRow();
  return [...compare.checked].filter((container) => container !== shown).map((container) => ({
    container, id: compareIdOf(container), fit: savedFitOf(container), name: container.fileName ?? 'EOS',
    color: compare.colors.get(container), nAtoms: atomCountOf(container),
  }));
}

/** The row whose saved EOS is the fit shown, while it is loaded; else null. */
function shownSavedRow() {
  const row = state.savedRow;
  return row && structureShip.container.includes(row) && savedFitOf(row) ? row : null;
}

/** Remember which row the fit shown came from (null: none) and move the
 *  Compare list's "shown" mark. */
function setSavedRow(row) {
  if (state.savedRow === row) return;
  state.savedRow = row;
  renderCompare();
}

/** The first overlay colour not in use. */
function freeCompareColor() {
  const used = new Set(compare.colors.values());
  return COMPARE_COLORS.find((c) => !used.has(c)) ?? COMPARE_COLORS[compare.colors.size % COMPARE_COLORS.length];
}

/**
 * What Compare EOS draws: per cell or per atom (and why), the units, the
 * ticked fits as overlays in those units, and — when ΔH is on — each
 * overlay's enthalpy against the fit shown with the pressures where they
 * cross, or a note why not.
 */
function compareView() {
  const entries = compareEntries();
  const hasMain = !!(state.volumes?.length && (state.evResult || state.pvResult));
  const counts = [...(hasMain ? [state.nAtoms ?? null] : []), ...entries.map((e) => e.nAtoms)];
  const norm = normalisation(compare.choice, counts);
  const perAtom = norm.mode === 'atom';
  const units = perAtom ? { volume: 'Å³/atom', energy: 'eV/atom' } : { volume: 'Å³', energy: 'eV' };
  const overlays = entries.map((e) => overlayOf(e.fit, { id: e.id, name: e.name, color: e.color, nAtoms: e.nAtoms, perAtom }));
  let dh = null;
  let dhNote = '';
  if (compare.showDH && overlays.length) {
    if (!hasMain) dhNote = 'ΔH is against the fit shown: fit or show an EOS first.';
    else if (!perAtom && norm.countsDiffer) dhNote = 'ΔH: the fits have different numbers of atoms per cell — switch to per atom.';
    else if (!state.evResult) dhNote = 'ΔH needs the energies of the fit shown (an E–V fit).';
    else {
      const n = perAtom ? state.nAtoms : 1;
      const ref = {
        ev: perAtom ? evPerAtom(state.evResult.params, n) : state.evResult.params,
        form: state.evResult.form ?? eosFormChoice,
        volumes: perAtom ? state.volumes.map((v) => v / n) : state.volumes,
      };
      const curves = [];
      const crossings = [];
      const missing = [];
      for (const o of overlays) {
        const d = o.ev ? enthalpyDifference(ref, { ev: o.ev, form: o.form, volumes: o.volumes }) : null;
        if (!d) {
          missing.push(o.name);
          continue;
        }
        curves.push({ id: o.id, name: o.name, color: o.color, pressures: d.pressures, dh: d.dh, inside: d.inside });
        for (const c of d.crossings) crossings.push({ id: o.id, name: o.name, color: o.color, ...c });
      }
      dh = { curves, crossings, unit: perAtom ? 'meV/atom' : 'meV/cell', refName: 'the fit shown' };
      if (missing.length) dhNote = `No ΔH for ${missing.join(', ')}: no E–V fit, or no pressures it shares with the fit shown.`;
    }
  }
  return { entries, overlays, mode: norm.mode, norm, units, dh, dhNote, hasMain };
}

/** The comparison table's rows: the fit shown, then each overlay, with its
 *  headline parameters in the view's units and (ΔH on) where it crosses. */
function compareTableRows(view) {
  const rows = [];
  if (view.hasMain) {
    const n = view.mode === 'atom' ? state.nAtoms : 1;
    const ev = state.evResult?.params ?? null;
    const pv = state.pvResult?.params ?? null;
    rows.push({
      // The fit shown's colour: its points' red (eosPlots.js COLORS.DATA).
      name: 'Fit shown', color: '#d62828', form: (state.evResult ?? state.pvResult).form, nAtoms: state.nAtoms ?? null,
      h: headline(n === 1 ? ev : evPerAtom(ev, n), n === 1 ? pv : pvPerAtom(pv, n)), crossings: null,
    });
  }
  for (const o of view.overlays) {
    rows.push({
      name: o.name, color: o.color, form: o.form, nAtoms: o.nAtoms, h: headline(o.ev, o.pv),
      crossings: view.dh ? view.dh.crossings.filter((c) => c.id === o.id) : null,
    });
  }
  return rows;
}

/** What the comparison says about itself: per cell or per atom, and why. */
function compareNote(view) {
  const notes = [];
  if (view.overlays.length && !view.hasMain) notes.push('They are drawn over the fit shown: fit or show an EOS first.');
  if (view.mode === 'atom') {
    notes.push(compare.choice === null ? 'Per atom: the fits have different numbers of atoms per cell.' : 'Per atom.');
  } else if (view.norm.countsDiffer) {
    notes.push('Per cell, though the cells differ in atoms: per atom compares them.');
  }
  if (!view.norm.perAtomPossible && (view.overlays.length || compare.choice === 'atom')) {
    notes.push('Per atom needs every fit\'s atom count; the fit shown is of a data file (no structures).');
  }
  if (view.dhNote) notes.push(view.dhNote);
  return notes.join(' ');
}

/** Fill the Compare EOS section: the saved rows to tick, per cell / per atom,
 *  ΔH, and the parameter table. */
function renderCompare(body = builtBody()) {
  const box = body?.querySelector('.eos-compare-body');
  if (!box) return;
  compareRows = savedEOSRows();
  const view = compareView();
  const count = body.querySelector('.eos-compare-count');
  if (count) count.textContent = compareRows.length ? ` (${compareRows.length} saved)` : '';
  const list = box.querySelector('.eos-compare-list');
  const shown = shownSavedRow();
  list.innerHTML = compareRows.length ? compareRows.map((c, i) => {
    const fit = savedFitOf(c);
    const isShown = c === shown;
    // The fit shown is this row's saved EOS: drawn already, not again.
    const on = compare.checked.has(c) && !isShown;
    const atoms = atomCountOf(c);
    const meta = [eosForm(fit.form).short, atoms ? `${atoms} atoms` : null, `${fit.volumes.length} points`].filter(Boolean).join(' · ');
    const title = isShown ? 'already shown as the main fit' : 'Draw this saved EOS over the fit shown';
    return `<label class="eos-compare-row${isShown ? ' is-shown' : ''}" title="${title}">`
      + `<input type="checkbox" data-eos-compare-row="${i}"${on ? ' checked' : ''}${isShown ? ' disabled' : ''}>`
      + `<span class="eos-compare-swatch"${on ? ` style="background:${compare.colors.get(c)}"` : ''}></span>`
      + `<span class="eos-compare-name">${escapeHtml(c.fileName ?? 'EOS')}</span>`
      + `${isShown ? '<span class="eos-compare-shown">shown</span>' : ''}`
      + `<span class="eos-compare-meta">${escapeHtml(meta)}</span></label>`;
  }).join('') : '<div class="eos-compare-empty">No saved EOS loaded: make one with Create EOS trajectory…, or open a .crysviz session that has one.</div>';
  for (const b of box.querySelectorAll('[data-eos-norm]')) {
    b.classList.toggle('active', view.mode === /** @type {HTMLElement} */ (b).dataset.eosNorm);
  }
  const atomBtn = /** @type {HTMLButtonElement} */ (box.querySelector('[data-eos-norm="atom"]'));
  atomBtn.disabled = !view.norm.perAtomPossible;
  atomBtn.title = view.norm.perAtomPossible
    ? 'Volumes and energies per atom: fits of cells with different numbers of atoms compare directly'
    : 'Per atom needs every fit\'s atom count (a fit of a data file has none)';
  const auto = box.querySelector('.eos-norm-auto');
  if (auto) auto.textContent = compare.choice === null ? 'automatic' : '';
  const dhToggle = /** @type {HTMLInputElement} */ (box.querySelector('#eosCompareDH'));
  dhToggle.checked = compare.showDH;
  box.querySelector('.eos-compare-note').textContent = compareNote(view);
  const rows = compareTableRows(view);
  const tableBox = box.querySelector('.eos-compare-params');
  tableBox.hidden = !view.overlays.length;
  if (!view.overlays.length) return;
  const u = view.units;
  const cross = (r) => (r.crossings === null ? '' : (r.crossings.length
    ? r.crossings.map((c) => `${c.pressure.toFixed(2)}${c.extrapolated ? '*' : ''}`).join(', ') : '–'));
  const num = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  tableBox.querySelector('.eos-compare-units').textContent = view.mode === 'atom' ? 'per atom' : 'per cell';
  tableBox.querySelector('table').innerHTML = `<tr><th></th><th>V₀ (${u.volume})</th><th>K₀ (GPa)</th><th>K₀′</th><th>E₀ (${u.energy})</th>`
    + `${view.dh ? '<th title="Where its enthalpy equals that of the fit shown; * extrapolated beyond one fit\'s points">ΔH = 0 (GPa)</th>' : ''}</tr>`
    + rows.map((r) => `<tr><td class="eos-compare-cell-name"><span class="eos-compare-swatch" style="background:${r.color}"></span>${escapeHtml(r.name)}</td>`
      + `<td>${num(r.h?.V0, 2)}</td><td>${num(r.h?.K0, 2)}</td><td>${num(r.h?.K0Prime, 2)}</td><td>${num(r.h?.E0, 4)}</td>`
      + `${view.dh ? `<td>${cross(r)}</td>` : ''}</tr>`).join('');
}

/** Redraw both EOS plots (the P-V one brings the ΔH card along). */
function redrawCompared() {
  safeRedraw('ev-plot');
  safeRedraw('pv-plot');
}

/** Tick or untick a saved row in Compare EOS (a ticked row keeps its colour). */
export function setCompared(container, on) {
  if (!savedFitOf(container)) return false;
  if (on && !compare.checked.has(container)) {
    compare.checked.add(container);
    compare.colors.set(container, freeCompareColor());
  } else if (!on) {
    compare.checked.delete(container);
    compare.colors.delete(container);
  }
  renderCompare();
  redrawCompared();
  return true;
}

/** Wire the Compare EOS section of a freshly built window body. */
function wireCompare(container) {
  const box = container.querySelector('.eos-compare-body');
  box.addEventListener('change', (e) => {
    const target = /** @type {HTMLInputElement} */ (e.target);
    if (target.dataset.eosCompareRow !== undefined) {
      const row = compareRows[Number(target.dataset.eosCompareRow)];
      if (row) setCompared(row, target.checked);
    } else if (target.id === 'eosCompareDH') {
      compare.showDH = target.checked;
      renderCompare(container);
      safeRedraw('dh-plot');
    }
  });
  box.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('[data-eos-norm]');
    if (!b || /** @type {HTMLButtonElement} */ (b).disabled) return;
    compare.choice = /** @type {'cell'|'atom'} */ (/** @type {HTMLElement} */ (b).dataset.eosNorm);
    renderCompare(container);
    redrawCompared();
  });
  renderCompare(container);
}

// ---- EOS trajectory ----------------------------------------------------------

/** A name for an EOS trajectory of the shown fit: eos_<form>_<source>. */
function defaultTrajectoryName() {
  const form = (state.evResult ?? state.pvResult)?.form ?? eosFormChoice;
  const n = state.volumes?.length ?? 0;
  const follow = state.follow;
  const from = follow?.source === 'trajectory' && follow.container?.fileName
    ? follow.container.fileName
    : `${n}_structures`;
  return `eos_${form}_${from}`;
}

/**
 * Make an "EOS trajectory" of the shown fit: a new Files-table row (selected)
 * whose frames are copies of the fitted structures in volume order — frame k
 * is plotted point k — carrying the fit as its EOS record
 * (eos/eosRecord.js), which a .crysviz save of the row keeps. Resolves to
 * the new container.
 * @param {string} [name] the row's name (default eos_<form>_<source>)
 */
export async function createEOSTrajectory(name) {
  if (!canCreateTrajectory()) throw new Error('There is no fit of loaded structures to make a trajectory of.');
  const rowName = String(name ?? '').trim() || defaultTrajectoryName();
  const points = state.framePoints.slice();
  const fit = {
    form: (state.evResult ?? state.pvResult).form ?? eosFormChoice,
    volumes: state.volumes, energies: state.energies, pressures: state.pressures,
    evResult: state.evResult, pvResult: state.pvResult,
    names: state.frameLabels, source: state.sourceLabel,
    // The reference data shown with the fit (as read, before the divisor).
    reference: state.referenceRawParsed?.volumes?.length ? {
      name: state.referenceName,
      points: state.referenceRawParsed,
      volumeDivisor: state.referenceVolumeDivisor,
      fit: state.referenceFit,
    } : null,
  };
  const frames = [];
  for (const p of points) {
    // Detached copies (a store-backed trajectory materialises the frame).
    const frame = await Promise.resolve(p.container.frameAtDetached(p.step));
    if (!frame) throw new Error('A fitted structure is no longer loaded: fit again first.');
    frames.push(frame);
  }
  const container = TrajectoryContainer.fromStructures(rowName, frames);
  container.eos = eosRecordFromFit(fit);
  initializeUIOnLoad(container, { restoreStoredPrefs: false });
  return container;
}

/** The Create EOS trajectory button: ask for a name, then make it. */
function promptCreateTrajectory(body) {
  if (!canCreateTrajectory()) return;
  const n = state.volumes.length;
  const label = eosForm((state.evResult ?? state.pvResult).form).label;
  const withRef = state.referenceRawParsed?.volumes?.length ? ' and the reference data' : '';
  openNamePopup({
    prompt: `Name of the EOS trajectory (${n} frames, the fitted structures in volume order, with the ${label} fit${withRef}; Download ▸ CrysViz saves it all):`,
    defaultName: defaultTrajectoryName(),
    confirmLabel: 'Create',
  }, (name) => {
    createEOSTrajectory(name).then((container) => {
      setStatus(builtBody() ?? body, `Created ${container.fileName}: ${n} frames with the ${label} fit${withRef}. `
        + 'Download ▸ CrysViz in the Files window saves it as a .crysviz session.');
    }).catch((error) => {
      setStatus(builtBody() ?? body, `Error: ${error.message}`);
      console.error(error);
    });
  });
}

/**
 * Show the fit an EOS trajectory carries (its EOS record, e.g. from a loaded
 * .crysviz session) in this window, as it was saved — no SciPy needed; a
 * switch of the equation of state refits its points. Stops following.
 * Resolves true when shown, false when the container has no usable record.
 * @param {object} container
 */
export async function showStoredEOS(container) {
  const fit = eosRecordToFit(container?.eos, container?.frameCount ?? container?.structures?.length ?? 0);
  if (!fit) return false;
  if (!getPanel('eos')?.built) openPanel('eos');
  const body = builtBody();
  if (!body) return false;
  fitGeneration += 1; // a fit still running must not replace this one
  // The previous fit's checks (marks, branches) belong to its points.
  clearChecks();
  referenceGeneration += 1; // a reference refit under way is for the old data
  stopFollowing();
  pickForm(fit.form);
  state.originalColumnData = {
    volumes: fit.volumes, energies: fit.energies, pressures: fit.pressures, native: true,
    columnInfo: { p: 2, e: 1, v: 0, headers: null, hasHeaders: false, hasEnergy: !!fit.energies },
  };
  state.volumes = fit.volumes;
  state.energies = fit.energies;
  state.pressures = fit.pressures;
  state.minEnergy = fit.energies ? Math.min(...fit.energies) : null;
  state.pvResult = fit.pvResult;
  state.evResult = fit.evResult;
  state.sourceLabel = fit.source;
  state.nAtoms = atomCountOf(container);
  // Before the plots are drawn: Compare EOS draws no overlay of this row.
  setSavedRow(container);
  setFramePoints(fit.volumes.map((_, step) => ({ container, step })),
    fit.names ?? fit.volumes.map((_, k) => `frame ${k + 1}`));
  // The reference data saved with it replace the window's; without any,
  // the window's own reference (if any) stays, refitted in this form.
  const ref = fit.reference;
  if (ref) {
    state.referenceRawParsed = { ...ref.points, hasHeaders: true };
    state.referenceName = ref.name;
    state.referenceVolumeDivisor = ref.volumeDivisor;
    rescaleReference();
    state.referenceFit = ref.fit;
    const divisorInput = /** @type {HTMLInputElement|null} */ (body.querySelector('#eosRefVolumeDivisor'));
    if (divisorInput) divisorInput.value = String(ref.volumeDivisor);
    updateReferenceInfo(body);
  }
  if (state.referenceRawParsed && state.referenceFit?.form !== fit.form) {
    refitReference(body, { quiet: true }).catch((error) => console.error(error));
  }
  setDataInfo(body, `${container.fileName}: the EOS saved with this trajectory (${fit.volumes.length} points`
    + `${fit.source ? `; ${fit.source}` : ''}${ref ? `; reference ${ref.name || 'data'}, ${ref.points.volumes.length} points` : ''}). `
    + 'Click a plot point to view its structure.');
  ensurePlotsWindowOpen();
  updateResultsUI(body);
  setPlotVisible('ev-plot', !!fit.evResult);
  setPlotVisible('pv-plot', true);
  if (fit.evResult) await redraw('ev-plot');
  await redraw('pv-plot');
  setStatus(body, `Saved ${eosForm(fit.form).label} fit shown. Pick another equation of state to refit its points.`);
  lastFitStatus = statusText;
  runChecks().catch((error) => console.error('EOS checks failed:', error));
  return true;
}

/** Recompute state.referenceRaw from the raw parsed file using the current
 *  volume divisor (primitive/conventional cell conversion). Pure/sync so
 *  callers can redraw the scatter immediately, without waiting on a re-fit. */
function rescaleReference() {
  if (!state.referenceRawParsed) return;
  const divisor = state.referenceVolumeDivisor > 0 ? state.referenceVolumeDivisor : 1;
  state.referenceRaw = {
    ...state.referenceRawParsed,
    volumes: state.referenceRawParsed.volumes.map((v) => v / divisor),
  };
}

/** Re-fit the reference P-V curve against the current (rescaled) reference
 *  data and redraw. */
/** `quiet` (a form switch refitting it): leave the plots window and the
 *  status line to the main refit. */
async function refitReference(container, { quiet = false } = {}) {
  if (!state.referenceRawParsed) return;
  // A refit that ends after newer reference data (another file, a saved
  // EOS's own reference) must not put its curve on them.
  const generation = ++referenceGeneration;
  // Reference curves render into the P-V plot, which only exists once a
  // primary fit produced something to show.
  if (!quiet && (state.pvResult || state.evResult)) ensurePlotsWindowOpen();
  rescaleReference();
  // Move the scatter points immediately (doesn't need a re-fit); the fitted
  // reference curve below catches up once SciPy responds.
  await redraw('pv-plot');
  try {
    setPyodideStatus(container, 'Fitting reference…');
    const fit = await fitReferencePV(state.referenceRaw.volumes, state.referenceRaw.pressures,
      (text) => setPyodideStatus(container, text), { form: eosFormChoice });
    if (generation !== referenceGeneration) return;
    setPyodideStatus(container, 'Fit engine: SciPy');
    // A fit that failed carries its starting guesses: no curve of those.
    const failed = !fit || ['error', 'not-converged'].includes(fit.failed);
    state.referenceFit = failed ? null : fit;
    await redraw('pv-plot');
    const n = state.referenceRaw.volumes.length;
    if (failed) {
      setStatus(container, `Reference data loaded (${plural(n, 'point')}), but its P-V fit `
        + `${fit?.failed === 'not-converged' ? 'did not converge' : 'failed'}: only its points are drawn.`);
    } else if (!quiet) {
      setStatus(container, `Reference data loaded (${plural(n, 'point')}).`);
    }
  } catch (error) {
    setStatus(container, `Error loading reference: ${error.message}`);
    console.error('EOS: the reference file could not be read:', error);
  }
}

/** The Reference section's line: which reference is loaded, or none. */
function updateReferenceInfo(container) {
  const el = container?.querySelector('.eos-ref-info');
  if (!el) return;
  const raw = state.referenceRawParsed;
  el.textContent = raw?.volumes?.length
    ? `Reference: ${state.referenceName || 'loaded data'} (${raw.volumes.length} point${raw.volumes.length === 1 ? '' : 's'})`
    : '';
}

async function handleReferenceFile(container, file) {
  setStatus(container, 'Reading reference file…');
  const text = await file.text();
  const lines = text.trim().split('\n').filter((l) => l.trim() !== '');
  try {
    const parsed = parseReferenceData(lines);
    if (!parsed.volumes.length) {
      throw new Error('no rows with a pressure and a volume found (columns P V, optionally an error; a header such as "# P V err" names them).');
    }
    state.referenceRawParsed = parsed;
    state.referenceName = file.name;
  } catch (error) {
    setStatus(container, `Error loading reference: ${error.message}`);
    console.error('EOS: the reference file could not be read:', error);
    return;
  }
  updateReferenceInfo(container);
  await refitReference(container);
}

async function resetReference(container) {
  referenceGeneration += 1; // a refit under way is of the data being cleared
  state.referenceRawParsed = null;
  state.referenceRaw = null;
  state.referenceFit = null;
  state.referenceVolumeDivisor = 1;
  state.referenceName = '';
  const divisorInput = container.querySelector('#eosRefVolumeDivisor');
  if (divisorInput) divisorInput.value = '1';
  const refFileInput = container.querySelector('#eosRefFileInput');
  if (refFileInput) refFileInput.value = '';
  updateReferenceInfo(container);
  await redraw('pv-plot');
  setStatus(container, 'Reference data cleared.');
}

/** The text a copy button ([data-eos-copy]) puts on the clipboard: one fit,
 *  the two branches, or everything (eos/eosCopyText.js). */
export function eosCopyText(which) {
  const points = state.volumes?.length ? {
    volumes: state.volumes, energies: state.energies, pressures: state.pressures,
    labels: state.frameLabels?.length === state.volumes.length ? state.frameLabels : null,
  } : null;
  const reference = state.referenceFit
    ? { fit: state.referenceFit, name: state.referenceName, nPoints: state.referenceRaw?.volumes?.length ?? null }
    : null;
  const transition = ignoreWarnings ? null : (state.checks?.transition ?? null);
  if (which === 'pv') return fitText('pv', state.pvResult);
  if (which === 'ev') return fitText('ev', state.evResult);
  if (which === 'branches') return branchesText(transition);
  if (which === 'compare') {
    const view = compareView();
    return view.overlays.length
      ? compareTableText(compareTableRows(view), { units: view.units, perAtom: view.mode === 'atom', withDH: !!view.dh })
      : '';
  }
  if (which === 'all' && (state.pvResult || state.evResult)) {
    return allText({
      form: (state.pvResult ?? state.evResult).form, info: dataInfoText,
      pv: state.pvResult, ev: state.evResult, reference, transition, points,
    });
  }
  return '';
}

function flashCopied(el) {
  el.classList.add('eos-copied');
  setTimeout(() => el.classList.remove('eos-copied'), 900);
}

/** Click-to-copy on any result value, and the copy buttons of the result
 *  blocks: delegated so they survive the innerHTML rebuild each time
 *  addEOSPanel reruns (and the Checks box's re-render). */
function wireCopyToClipboard(container) {
  // The body element outlives rebuilds (only its content is replaced): once.
  if (container.dataset.eosCopyWired) return;
  container.dataset.eosCopyWired = '1';
  container.addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const button = /** @type {HTMLElement|null} */ (target.closest('[data-eos-copy]'));
    const cell = button ? null : target.closest('.eos-copy-value');
    const text = button ? eosCopyText(button.dataset.eosCopy) : (cell?.textContent.trim() ?? '');
    if (!text) return;
    if (!navigator.clipboard?.writeText) {
      setStatus(container, 'Clipboard is not available in this browser.');
      return;
    }
    // The button flashes, as in the Files window; the status line keeps
    // what it says about the fit.
    navigator.clipboard.writeText(text).then(() => flashCopied(button ?? cell)).catch((error) => {
      setStatus(container, 'Copy failed.');
      console.error('Copy failed:', error);
    });
  });
}

function wireDropZone(zone, input, onFile) {
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('highlight'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('highlight'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('highlight');
    if (e.dataTransfer.files.length) onFile(e.dataTransfer.files[0]);
  });
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { if (input.files.length) onFile(input.files[0]); });
}

export function addEOSPanel(target = 'cvPanelBody-eos') {
  const container = document.getElementById(target);
  if (!container) return;

  container.innerHTML = `
    <div class="control-group eos-structures-group">
      <label class="eos-group-label">From loaded structures</label>
      <div class="eos-unit-list">
        <div class="eos-unit-row" title="Which structures are the points: the rows ticked in the Files window, or every frame of the selected trajectory">
          <label for="eosStructSource">Source</label>
          <select id="eosStructSource">
            <option value="selected">Checked structures (0)</option>
            <option value="trajectory">Selected trajectory</option>
          </select>
        </div>
        <div class="eos-unit-row" title="Which frame of each checked row is its point: the last (a relaxation's end point) or the one its step box shows">
          <label for="eosStructFrame">Frame of each</label>
          <select id="eosStructFrame">
            <option value="last">Last</option>
            <option value="shown">Shown</option>
          </select>
        </div>
      </div>
      <div class="eos-primary-actions-row">
        <button type="button" id="eosShowStoredBtn" class="eos-pane-btn" hidden title="Show the fit this EOS trajectory was saved with">Show saved EOS</button>
        <button type="button" id="eosStructFitBtn" class="eos-pane-btn" title="Fit the volume, energy and pressure of these structures; the fit then follows the Files window">Fit structures</button>
      </div>
    </div>

    <details class="control-group eos-collapsible">
      <summary class="eos-collapsible-summary">
        <span class="eos-collapsible-arrow">▶</span>
        Compute from potential
      </summary>
      <div class="eos-collapsible-body">
        <div class="eos-unit-list">
          <div class="eos-unit-row">
            <label for="eosComputePoints">Points</label>
            <input type="number" id="eosComputePoints" value="7" min="3" max="21" step="1">
          </div>
          <div class="eos-unit-row">
            <label for="eosComputePMin">P min (GPa)</label>
            <input type="number" id="eosComputePMin" value="-2" step="any">
          </div>
          <div class="eos-unit-row">
            <label for="eosComputePMax">P max (GPa)</label>
            <input type="number" id="eosComputePMax" value="20" step="any">
          </div>
          <div class="eos-unit-row">
            <label for="eosComputeFmax">Force tol (eV/Å)</label>
            <input type="number" id="eosComputeFmax" value="0.01" min="0.0001" step="any">
          </div>
          <div class="eos-unit-row">
            <label for="eosComputeMaxSteps">Max relax steps</label>
            <input type="number" id="eosComputeMaxSteps" value="200" min="1" step="1">
          </div>
        </div>
        <div class="eos-primary-actions-row">
          <button type="button" id="eosComputeBtn" class="eos-pane-btn">Compute</button>
          <button type="button" id="eosComputeStopBtn" class="eos-pane-btn" disabled>Stop</button>
        </div>
        <div class="eos-compute-status"></div>
      </div>
    </details>

    <div class="control-group eos-units-group">
      <label class="eos-group-label">From a data file (results always in Å³ / eV / GPa)</label>
      <div class="eos-unit-list">
        <div class="eos-unit-row">
          <label for="eosEnergyUnits">Energy</label>
          <select id="eosEnergyUnits">
            <option value="eV">eV</option>
            <option value="Ry">Ry</option>
            <option value="Hartree">Hartree</option>
          </select>
        </div>
        <div class="eos-unit-row">
          <label for="eosPressureUnits">Pressure</label>
          <select id="eosPressureUnits">
            <option value="GPa">GPa</option>
            <option value="kBar">kBar</option>
          </select>
        </div>
        <div class="eos-unit-row">
          <label for="eosVolumeUnits">Volume</label>
          <select id="eosVolumeUnits">
            <option value="Å³">Å³</option>
            <option value="Bohr³">Bohr³</option>
          </select>
        </div>
      </div>
      <div class="eos-drop-zone" id="eosDropZone">Drop P/E/V data file here, or click to select</div>
      <input type="file" id="eosFileInput" accept=".txt,.dat,.csv" hidden>
    </div>

    <details class="control-group eos-collapsible">
      <summary class="eos-collapsible-summary">
        <span class="eos-collapsible-arrow">▶</span>
        Reference data
      </summary>
      <div class="eos-collapsible-body">
        <div class="eos-drop-zone eos-drop-zone-ref" id="eosRefDropZone">Drop reference file (P V error), or click to select</div>
        <input type="file" id="eosRefFileInput" accept=".txt,.dat,.csv" hidden>
        <div class="eos-ref-info"></div>
        <div class="eos-ref-divisor-row">
          <label for="eosRefVolumeDivisor">Divide reference volume by</label>
          <input type="number" id="eosRefVolumeDivisor" value="1" min="0.0001" step="any">
          <button type="button" id="eosRefResetBtn" class="eos-pane-btn">Reset</button>
        </div>
      </div>
    </details>

    <details class="control-group eos-collapsible eos-compare">
      <summary class="eos-collapsible-summary">
        <span class="eos-collapsible-arrow">▶</span>
        Compare EOS<span class="eos-compare-count"></span>
      </summary>
      <div class="eos-collapsible-body eos-compare-body">
        <div class="eos-compare-list"></div>
        <div class="eos-unit-row eos-compare-norm" title="How fits of different cells compare: per cell as fitted, or per atom (automatic: per atom when the numbers of atoms per cell differ)">
          <span class="eos-compare-label">Volumes and energies</span>
          <span class="eos-seg" role="group" aria-label="Per cell or per atom">
            <button type="button" data-eos-norm="cell">Per cell</button>
            <button type="button" data-eos-norm="atom">Per atom</button>
          </span>
          <span class="eos-norm-auto"></span>
        </div>
        <label class="toggle_row toggle_container eos-compare-dh" title="Plot each compared EOS's enthalpy against the fit shown, ΔH(P), and list the pressures where they cross (a transition between phases)">
          <span class="toggle_switch">
            <input type="checkbox" id="eosCompareDH">
            <span class="toggle_slider"></span>
          </span>
          <span class="toggle_text">Show ΔH(P)</span>
        </label>
        <div class="eos-compare-note"></div>
        <div class="eos-compare-params" hidden>
          <div class="eos-block-head">
            <span class="eos-compare-title">Parameters, <span class="eos-compare-units">per cell</span></span>
            <button type="button" class="eos-copy-btn" data-eos-copy="compare" title="Copy the comparison table (space-separated)">⧉</button>
          </div>
          <div class="eos-compare-table-wrap"><table class="result-table eos-result-table eos-compare-table"></table></div>
        </div>
      </div>
    </details>

    <div class="control-group eos-form-group">
      <div class="eos-unit-row" title="The equation of state fitted to every dataset: Birch–Murnaghan 3rd order (V₀, K₀, K₀′), 2nd order (K₀′ held at 4) or Vinet. A switch refits the data shown.">
        <label for="eosForm">Equation of state</label>
        <select id="eosForm">
          ${Object.entries(EOS_FORMS).map(([id, f]) => `<option value="${id}">${f.label}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="control-group eos-status-group">
      <div class="eos-column-info"></div>
      <div class="eos-pyodide-status">Fit engine: SciPy (loads on first fit)</div>
      <div class="eos-status"></div>
      <div class="eos-primary-actions-row">
        <button type="button" id="eosResetFitBtn" class="eos-pane-btn" title="Clear the fit, whichever data it is of">Reset fit</button>
      </div>
    </div>

    <div class="eos-results control-group" hidden>
      <label class="toggle_row toggle_container eos-ignore-warnings" title="Keep the plots clean: no flagged points, shaded jumps or branches, and no Checks list. The checks still run; switch off to see what they found. For this session.">
        <span class="toggle_switch">
          <input type="checkbox" id="eosIgnoreWarnings" ${ignoreWarnings ? 'checked' : ''}>
          <span class="toggle_slider"></span>
        </span>
        <span class="toggle_text">Ignore warnings</span>
      </label>
      <div class="eos-checks"></div>
      <div class="eos-pv-results">
        <div class="eos-block-head">
          <h4 id="eos-pv-title">P-V Fit</h4>
          <button type="button" class="eos-copy-btn" data-eos-copy="pv" title="Copy the P-V fit (parameters, errors, residuals)">⧉</button>
        </div>
        <table class="result-table eos-result-table">
          <tr><th>Parameter</th><th>Value</th></tr>
          <tr><td>V₀</td><td class="eos-copy-value" title="Click to copy" id="eos-pv-V0"></td></tr>
          <tr><td>K₀</td><td class="eos-copy-value" title="Click to copy" id="eos-pv-K0"></td></tr>
          <tr><td>K₀′</td><td class="eos-copy-value" title="Click to copy" id="eos-pv-K0Prime"></td></tr>
        </table>
        <div class="eos-fit-stats">
          RMS Error: <span class="eos-copy-value" title="Click to copy" id="eos-pv-rms"></span><br>
          Max Residual: <span class="eos-copy-value" title="Click to copy" id="eos-pv-maxres"></span><br>
          Points: <span id="eos-pv-points"></span>
        </div>
      </div>

      <div class="eos-ev-results">
        <div class="eos-block-head">
          <h4 id="eos-ev-title">E-V Fit</h4>
          <button type="button" class="eos-copy-btn" data-eos-copy="ev" title="Copy the E-V fit (parameters, errors, residuals)">⧉</button>
        </div>
        <table class="result-table eos-result-table">
          <tr><th>Parameter</th><th>Value</th></tr>
          <tr><td>E₀</td><td class="eos-copy-value" title="Click to copy" id="eos-ev-E0"></td></tr>
          <tr><td>V₀</td><td class="eos-copy-value" title="Click to copy" id="eos-ev-V0"></td></tr>
          <tr><td>K₀</td><td class="eos-copy-value" title="Click to copy" id="eos-ev-K0"></td></tr>
          <tr><td>K₀′</td><td class="eos-copy-value" title="Click to copy" id="eos-ev-K0Prime"></td></tr>
        </table>
        <div class="eos-fit-stats">
          RMS Error: <span class="eos-copy-value" title="Click to copy" id="eos-ev-rms"></span><br>
          Max Residual: <span class="eos-copy-value" title="Click to copy" id="eos-ev-maxres"></span><br>
          Points: <span id="eos-ev-points"></span>
        </div>
      </div>
      <div class="eos-primary-actions-row">
        <button type="button" id="eosCopyAllBtn" class="eos-pane-btn" data-eos-copy="all" title="Copy both fits, the reference fit, the two branches of a jump and every point (V, E, P tab-separated) as text">Copy all</button>
        <button type="button" id="eosCreateTrajBtn" class="eos-pane-btn" disabled>Create EOS trajectory…</button>
      </div>
    </div>
  `;

  const energySel = container.querySelector('#eosEnergyUnits');
  const pressureSel = container.querySelector('#eosPressureUnits');
  const volumeSel = container.querySelector('#eosVolumeUnits');
  energySel.value = state.units.energy;
  pressureSel.value = state.units.pressure;
  volumeSel.value = state.units.volume;

  const onUnitsChange = async () => {
    state.units = { energy: energySel.value, pressure: pressureSel.value, volume: volumeSel.value };
    // Loaded structures and computed scans are in Å³ / eV / GPa already.
    if (state.originalColumnData && !state.originalColumnData.native) await fitAndDisplay(container);
  };
  energySel.addEventListener('change', onUnitsChange);
  pressureSel.addEventListener('change', onUnitsChange);
  volumeSel.addEventListener('change', onUnitsChange);

  wireDropZone(
    container.querySelector('#eosDropZone'),
    container.querySelector('#eosFileInput'),
    (file) => handlePrimaryFile(container, file),
  );
  container.querySelector('#eosResetFitBtn').addEventListener('click', () => resetFit(container));

  wireCompare(container);
  container.querySelector('#eosIgnoreWarnings').addEventListener('change', (e) => {
    setIgnoreWarnings(/** @type {HTMLInputElement} */ (e.target).checked);
  });

  const formSel = /** @type {HTMLSelectElement} */ (container.querySelector('#eosForm'));
  formSel.value = eosFormChoice;
  formSel.addEventListener('change', () => {
    setEOSForm(formSel.value).catch((error) => {
      setStatus(container, `Error: ${error.message}`);
      console.error(error);
    });
  });

  const structSourceSel = /** @type {HTMLSelectElement} */ (container.querySelector('#eosStructSource'));
  const structFrameSel = /** @type {HTMLSelectElement} */ (container.querySelector('#eosStructFrame'));
  // A pick while the fit follows loaded structures re-targets it at once;
  // otherwise it only says what Fit structures will take.
  structSourceSel.addEventListener('change', () => {
    structSourceChoice = structSourceSel.value;
    if (state.follow) startFollowing().catch((error) => console.error(error));
    else updateStructControls();
  });
  structFrameSel.addEventListener('change', () => {
    structFrameChoice = /** @type {'last' | 'shown'} */ (structFrameSel.value);
    if (state.follow?.source === 'selected') startFollowing().catch((error) => console.error(error));
  });
  container.querySelector('#eosCreateTrajBtn').addEventListener('click', () => promptCreateTrajectory(container));
  container.querySelector('#eosShowStoredBtn').addEventListener('click', () => {
    showStoredEOS(structureShip.container[fileBrowser.selectedRowIndex]).catch((error) => {
      setStatus(container, `Error: ${error.message}`);
      console.error(error);
    });
  });
  container.querySelector('#eosStructFitBtn').addEventListener('click', () => {
    startFollowing().catch((error) => {
      setStatus(container, `Error: ${error.message}`);
      console.error(error);
    });
  });
  updateStructControls();

  container.querySelector('#eosComputeBtn').addEventListener('click', () => runComputeFromPotential(container));
  // Which potential the scan runs with, its caveat, and the NEP warning for
  // the scan's top pressure.
  const computeBody = container.querySelector('#eosComputePoints')?.closest('.eos-collapsible-body');
  if (computeBody) {
    const pMax = /** @type {HTMLInputElement} */ (container.querySelector('#eosComputePMax'));
    const notice = mountPotentialNotice(computeBody, {
      before: computeBody.firstElementChild,
      pressures: () => [{ label: 'P max', gpa: parseFloat(pMax.value) }],
    });
    pMax.addEventListener('input', () => notice.update());
  }
  container.querySelector('#eosComputeStopBtn').addEventListener('click', () => {
    const job = runningJob('eos');
    if (!job) return;
    cancelJob(job.id);
    setComputeStatus(container, 'Stopping…');
  });
  // A rebuild mid-scan must not re-enable Compute.
  syncComputeButtons();

  wireDropZone(
    container.querySelector('#eosRefDropZone'),
    container.querySelector('#eosRefFileInput'),
    (file) => handleReferenceFile(container, file),
  );

  const refDivisorInput = container.querySelector('#eosRefVolumeDivisor');
  refDivisorInput.value = String(state.referenceVolumeDivisor);
  updateReferenceInfo(container);
  let refDivisorDebounce = 0;
  // 'input' (not just 'change') so the scatter moves while typing/spinning,
  // not only after blur/Enter; the (slower) re-fit is debounced.
  refDivisorInput.addEventListener('input', () => {
    const value = parseFloat(refDivisorInput.value);
    state.referenceVolumeDivisor = Number.isFinite(value) && value > 0 ? value : 1;
    rescaleReference();
    redraw('pv-plot').catch((error) => console.error(error));
    clearTimeout(refDivisorDebounce);
    refDivisorDebounce = setTimeout(() => refitReference(container), 400);
  });

  container.querySelector('#eosRefResetBtn').addEventListener('click', () => resetReference(container));

  wireCopyToClipboard(container);

  setRedrawHandler(redraw);

  // Re-populate the panel from already-loaded data (e.g. re-expanding after a
  // structure switch rebuilt this panel's body).
  if (state.pvResult || state.evResult) {
    updateResultsUI(container);
    setPlotVisible('ev-plot', !!state.evResult);
    if (state.evResult) safeRedraw('ev-plot');
    safeRedraw('pv-plot');
  }
  // The Checks list (warnings, Fit two branches, …) of the fit shown.
  renderChecks();
  if (dataInfoText) setDataInfo(container, dataInfoText);
  if (statusText) renderStatus(container);
  // Built (a rebuild for a new selection, or the first opening): a selected
  // saved row shows its fit, by the same rules.
  setTimeout(followSavedSelection, 0);
}

export function removeEOSPanel() {
  // Fit data intentionally persists in module state across rebuilds (e.g. a
  // structure switch): the EOS dataset is independent of the loaded crystal
  // structure, so there is nothing structure-specific to tear down here.
}
