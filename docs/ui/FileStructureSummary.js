// "Parameters" section of the Files window: a collapsible block under the
// structure table showing the SELECTED structure's scalar properties (energy,
// pressure, max force — whichever it carries) and its full stress tensor in
// GPa (compression positive, model/Stress.js), its lattice (vectors,
// parameters, volume), its atomic positions (fractional or Cartesian) and
// its Wyckoff positions (the site symmetry only in the copied text — the
// sidebar is too narrow for a sixth column), all of it plain selectable text (drag-select and
// copy like anywhere else; the app otherwise disables selection in panels),
// with a copy button per block — plus the ✎ button that opens the same
// Modify Structure panel as the pen in the Structure window.
//
// Follows the selection (state/structures.js's active-structure change) and
// live edits (core/crystal-viewer.js's updateVisualization calls
// refreshFileStructureSummary, which only re-renders when the lattice or the
// positions actually changed). Wyckoff positions come from the structure's
// active Wyckoff lock when it has one; else, for a structure read from a CIF
// whose declared operations close on its atoms, from that declared symmetry
// (the file's own space group and orbits — Moyo is only asked, at the app's
// symprec, for the Wyckoff letters the file cannot name); else from a moyo
// analysis at a tight fixed tolerance (WYCKOFF_TOLERANCE) — run debounced, and
// only while the section is open, so trajectory playback with the section
// folded costs nothing.
//
// A structure read from a CIF with its errors (model/cifErrors.js) shows them
// as the measurements do, while "Show CIF Errors" is on: the lattice vectors'
// components (through the cell's own orientation), the cell parameters
// and volume as a = 5.4307(2) Å, the fractional positions and the Wyckoff
// coordinates as 0.6234(5); the copy buttons carry them too. An atom moved
// from where the CIF put it, or a changed cell, loses its errors here as
// everywhere else. Cartesian positions are shown without.
//
// A trajectory made by an MD run or a relaxation in the Atomistic window
// carries what it was run with (model/runRecords.js); for those the section
// gets a second tab, **Run**, listing each run's settings and outcome (with
// a copy button per run). It is the trajectory's, not the frame's: the same
// on every frame.

import { fileBrowser, general } from '../state/store.js';
import { hasCifErrors, cellParameterSus, latticeVectorSus, fracCoordinateSus } from '../model/cifErrors.js';
import { onActiveStructureChange, getContainers, getContainerForStructure } from '../state/structures.js';
import { dataSourceOf } from '../model/dataSource.js';
import { runRecordRows, runRecordText, runRecordTitle } from '../model/runRecords.js';
import { getPanelPref, setPanelPref } from './panels/PanelManager.js';
import { openModifyStructurePanel } from './addToStructureModule/AddStructureModule.js';
import {
  analyzeStructureSymmetry, buildCifWyckoffSymmetryState, cifSymmetryIsUsable, defaultSymprec,
} from './SymmetryEditModule.js';
import { hallEntry, symdataHallUrl } from './BackendPanel/hallSymbols.js';
import {
  latticeText, latticeParamsText, latticeParamItems, positionsTable, wyckoffRows, wyckoffText,
  structureSummaryText, scalarProperties, stressTensorText, coordText,
} from './structureSummaryText.js';

const ROOT_ID = 'fileStructureSummary';
const OPEN_PREF = 'fileStructureInfoOpen';
// Rows shown in the positions table before it is cut short (the copy still
// carries every atom) — a 5 000-atom MD frame must not stall the Files window.
const MAX_SHOWN_ROWS = 400;
const WYCKOFF_DEBOUNCE_MS = 250;
// A deliberately tight symprec for the Wyckoff analysis this section runs
// itself: the Parameters block reports the symmetry the structure actually
// has, not the looser grouping a bigger tolerance would merge sites into.
// (An active Wyckoff lock, when the structure has one, still wins over this.)
const WYCKOFF_TOLERANCE = 1e-5;

const state = {
  structure: null,
  /** Lattice + positions signature of what is rendered, for cheap "changed?" checks. */
  signature: '',
  cartesian: false,
  /** Which tab is chosen: 'structure' or 'run' (the latter only shows for a trajectory with runs). */
  tab: 'structure',
  /** @type {{signature: string, tolerance: number, info: object | null, error: string | null,
   *           source: 'lock' | 'cif' | 'analysis', lock: object | null,
   *           pending?: boolean,
   *           detected?: {spaceGroup: string, number: number | null, tolerance: number} | null} | null} */
  wyckoff: null,
  wyckoffTimer: 0,
  wyckoffToken: 0,
};

let subscribed = false;

function root() {
  return document.getElementById(ROOT_ID);
}

function q(sel) {
  return root()?.querySelector(sel) ?? null;
}

function isOpen() {
  return !!root()?.open;
}

function selectedName() {
  return fileBrowser.selectedRow?.querySelector('.name-inner')?.textContent?.trim() || '';
}

/** The run records of the selected row's trajectory ([] for anything else). */
function selectedRuns() {
  const row = getContainers()[fileBrowser.selectedRowIndex];
  return Array.isArray(row?.runs) ? row.runs : [];
}

/** Where the structure's energy, forces and stress came from ("VASP",
 *  "PET-MAD xs"): its own, else its file's (model/dataSource.js). */
function sourceOf(structure) {
  const row = getContainers()[fileBrowser.selectedRowIndex];
  return dataSourceOf(structure, row?.structures?.includes(structure) ? row : getContainerForStructure(structure));
}

/** Cheap identity of the shown geometry: the lattice and every position at
 *  6 decimals — what the tables display, so a change below that is no
 *  change. Atom count and elements are folded in through the positions. */
function signatureOf(structure) {
  if (!structure) return '';
  const parts = [structure.lattice.flat().map((v) => v.toFixed(6)).join(',')];
  for (let i = 0; i < structure.atoms.length; i++) {
    parts.push(structure.elements[i], structure.atoms[i].position.map((v) => v.toFixed(6)).join(','));
  }
  return parts.join('|');
}

// ---- CIF errors -----------------------------------------------------------------

/** Whether the shown structure's CIF errors are written with its values. */
function errorsShown(structure) {
  return general.showCifErrors !== false && hasCifErrors(structure);
}

/** The cell's s.u.s [a, b, c, α, β, γ, V] when shown, else null. */
function cellSus(structure) {
  return errorsShown(structure) ? cellParameterSus(structure) : null;
}

/** The lattice vectors' component s.u.s (3×3) when shown, else null. */
function latticeSus(structure) {
  return errorsShown(structure) ? latticeVectorSus(structure) : null;
}

/** An atom's fractional-coordinate s.u.s, as positionsTable takes them, or
 *  null when none are shown. */
function fracSuOf(structure) {
  return errorsShown(structure) ? (i) => fracCoordinateSus(structure, i) : null;
}

// ---- clipboard ----------------------------------------------------------------

function flash(el) {
  if (!el) return;
  el.classList.add('fss-copied');
  setTimeout(() => el.classList.remove('fss-copied'), 900);
}

function copyText(text, flashEl) {
  if (!text) return;
  if (!navigator.clipboard?.writeText) {
    setStatus('Clipboard is not available in this browser.');
    return;
  }
  navigator.clipboard.writeText(text).then(() => flash(flashEl)).catch((error) => {
    setStatus('Copy failed.');
    console.error('Copy failed:', error);
  });
}

function setStatus(text) {
  const el = q('#fssStatus');
  if (el) el.textContent = text;
}

/** The text a block's copy button puts on the clipboard. */
function blockText(block) {
  if (block.startsWith('run:')) {
    const runs = selectedRuns();
    const i = Number(block.slice(4));
    return runs[i] ? runRecordText(runs[i], i, runs.length) : '';
  }
  const { structure } = state;
  if (!structure) return '';
  const su = fracSuOf(structure);
  if (block === 'lattice') {
    return `${latticeText(structure.lattice, latticeSus(structure))}\n${latticeParamsText(structure.lattice, cellSus(structure))}`;
  }
  if (block === 'positions') return positionsTable(structure, state.cartesian, { su }).text;
  if (block === 'wyckoff') return state.wyckoff?.info ? wyckoffText(state.wyckoff.info, { su }) : '';
  if (block === 'stress') return stressTensorText(structure);
  if (block === 'all') {
    return structureSummaryText(structure, {
      name: selectedName(), cartesian: state.cartesian, wyckoff: state.wyckoff?.info ?? null,
      cellSu: cellSus(structure), latticeSu: latticeSus(structure), su, source: sourceOf(structure),
    });
  }
  return '';
}

// ---- rendering -----------------------------------------------------------------

const fmt = (v, digits = 6) => (Number.isFinite(v) ? v.toFixed(digits) : '–');
const cell = (text) => `<td>${escapeHtml(text)}</td>`;

function escapeHtml(text) {
  return String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
}

// Assign only when the markup changed, so a refresh that finds the same values
// (most relax/MD viewer updates re-check) leaves any text selection alone.
function setHtml(el, html) {
  if (el.innerHTML !== html) el.innerHTML = html;
}

function renderProperties(structure) {
  const el = q('#fssProperties');
  if (!el) return;
  const rows = scalarProperties(structure);
  const source = sourceOf(structure);
  el.hidden = false;
  // Energy, pressure, max force — the scalars the frame carries — as chips at
  // the top, plain selectable text like everything else, after where they came
  // from ("Source: VASP", "Source: PET-MAD xs"). A plain geometry file (a
  // POSCAR, a CIF) carries none — say so rather than showing an empty gap.
  const sourceChip = source
    ? `<span class="fss-chip fss-source" id="fssSource" title="Where the energy, forces and stress came from">Source: ${escapeHtml(source)}</span>`
    : '';
  setHtml(el, rows.length || source
    ? sourceChip + rows.map((r) =>
      `<span class="fss-chip">${escapeHtml(r.label)} = ${fmt(r.value, r.digits)} ${escapeHtml(r.unit)}</span>`).join('')
    : '<span class="fss-muted">No energy, force or stress data for this structure.</span>');
  // The full stress tensor under the chips, when the structure carries one.
  const block = q('#fssStressBlock');
  const pre = q('#fssStress');
  if (!block || !pre) return;
  const stress = stressTensorText(structure);
  block.hidden = !stress;
  if (pre.textContent !== stress) pre.textContent = stress;
}

function renderLattice(structure) {
  const pre = q('#fssLattice');
  const params = q('#fssParams');
  if (!pre || !params) return;
  // The vectors and one chip per parameter, each with its CIF error when it
  // has one.
  const text = latticeText(structure.lattice, latticeSus(structure));
  if (pre.textContent !== text) pre.textContent = text;
  const su = cellSus(structure);
  setHtml(params, latticeParamItems(structure.lattice, su)
    .map((item) => `<span class="fss-chip">${escapeHtml(item)}</span>`).join(''));
  // Say where the digits in parentheses come from, once, while any are shown
  // (the cell's, or an atom's that kept its error).
  const note = q('#fssSuNote');
  if (note) {
    const fracSu = fracSuOf(structure);
    note.hidden = !(su?.some((v) => v > 0)
      || (fracSu && structure.atoms.some((_, i) => fracSu(i)?.some((v) => v > 0))));
  }
}

function renderPositions(structure) {
  const tbody = q('#fssPositionsBody');
  const note = q('#fssPositionsNote');
  const head = q('#fssPositionsHead');
  if (!tbody || !note || !head) return;
  const { rows } = positionsTable(structure, state.cartesian, { su: fracSuOf(structure) });
  head.textContent = state.cartesian ? 'Cartesian positions (Å)' : 'Fractional positions';
  const shown = rows.slice(0, MAX_SHOWN_ROWS);
  tbody.innerHTML = shown.map((r) => `<tr>
      <td class="fss-idx">${r.index}</td>${cell(r.label)}${r.xyz.map((v, k) => cell(coordText(v, r.su?.[k]))).join('')}
    </tr>`).join('');
  note.textContent = rows.length > shown.length
    ? `Showing ${shown.length} of ${rows.length} atoms — the copy carries all of them.`
    : `${rows.length} atom${rows.length === 1 ? '' : 's'}`;
  q('#fssFracBtn')?.classList.toggle('active', !state.cartesian);
  q('#fssCartBtn')?.classList.toggle('active', state.cartesian);
}

function renderWyckoff() {
  const tbody = q('#fssWyckoffBody');
  const line = q('#fssSpaceGroup');
  const table = q('#fssWyckoffTable');
  if (!tbody || !line || !table) return;
  const w = state.wyckoff;
  if (!w || w.signature !== state.signature) {
    line.textContent = isOpen() ? 'Analysing symmetry…' : '';
    table.hidden = true;
    tbody.innerHTML = '';
    return;
  }
  if (w.error) {
    line.textContent = w.error;
    table.hidden = true;
    tbody.innerHTML = '';
    return;
  }
  const info = w.info;
  // "Pnnm (58)" — linked to the symbol's symdata page, like the Symmetry
  // panel, when a Hall number is known (a fresh analysis always has one; an
  // active Wyckoff lock may not, and then it stays plain text).
  const sgLabel = escapeHtml(info.spaceGroup) + (info.number ? ` (${info.number})` : '');
  const hall = Number.isInteger(info.hallNumber) ? hallEntry(info.hallNumber) : null;
  const url = hall ? symdataHallUrl(hall.symbol) : null;
  const sg = url
    ? `<a class="sym-link" href="${url}" target="_blank" rel="noopener noreferrer">${sgLabel}</a>`
    : sgLabel;
  const fmtTol = (t) => (t < 1e-3 ? t.toExponential(0) : String(t));
  const source = w.source === 'lock' ? 'from the active Wyckoff lock'
    : w.source === 'cif' ? 'declared by the CIF'
      : `tolerance ${fmtTol(w.tolerance)} Å`;
  // A CIF whose geometry analyses to a different group than it declares gets
  // that said next to the declared one, rather than silently either way.
  const detected = w.detected;
  const disagreement = detected && detected.number !== info.number
    ? ` · geometry at ${fmtTol(detected.tolerance)} Å: ${escapeHtml(detected.spaceGroup)}${detected.number ? ` (${detected.number})` : ''}`
    : '';
  line.innerHTML = `Space group ${sg}`
    + ` <span class="fss-muted">· ${info.rows.length} orbit${info.rows.length === 1 ? '' : 's'} (${source})${disagreement}</span>`;
  table.hidden = false;
  const su = state.structure ? fracSuOf(state.structure) : null;
  tbody.innerHTML = info.rows.map((r) => {
    const sus = su && Number.isInteger(r.repIndex) ? su(r.repIndex) : null;
    return `<tr>
      ${cell(r.element)}${cell(r.wyckoff)}${r.xyz.map((v, k) => cell(coordText(v, sus?.[k]))).join('')}
    </tr>`;
  }).join('');
}

/** Run (or reuse) the symmetry analysis for the shown structure. The active
 *  Wyckoff lock is authoritative when there is one; otherwise moyo at the
 *  a tight fixed tolerance, debounced against playback. */
function scheduleWyckoff() {
  clearTimeout(state.wyckoffTimer);
  const { structure, signature } = state;
  if (!structure || !isOpen()) return;
  const tolerance = WYCKOFF_TOLERANCE;
  // Where the rows come from decides the cache key together with the geometry:
  // the same cell loaded twice (once locked, once plain) or re-locked must not
  // reuse rows built for the other lock state.
  const lock = structure.symmetry?.mode === 'wyckoff' ? structure.symmetry : null;
  const cifSym = !lock && structure.cifSymmetry && cifSymmetryIsUsable(structure, structure.cifSymmetry)
    ? structure.cifSymmetry
    : null;
  const source = lock ? 'lock' : cifSym ? 'cif' : 'analysis';
  const cached = state.wyckoff;
  // A pending entry (CIF rows shown, Moyo letters still to come) is not a
  // hit: the clearTimeout above just cancelled its fetch, so it is re-armed.
  if (cached && cached.signature === signature && cached.tolerance === tolerance
      && cached.source === source && cached.lock === lock && !cached.pending) {
    renderWyckoff();
    return;
  }
  if (lock) {
    state.wyckoff = { signature, tolerance, info: wyckoffRows(structure, { lock }), error: null, source, lock };
    renderWyckoff();
    return;
  }
  const token = ++state.wyckoffToken;

  // A CIF's own symmetry, when its operations close on the loaded atoms: the
  // declared group and orbits render at once (letters '?'), then Moyo — at
  // the app's symprec, since this is confirming a declared group rather than
  // measuring one — supplies the letters when it finds the same group, or the
  // disagreement to show when it does not.
  const cifLock = cifSym ? buildCifWyckoffSymmetryState(structure, cifSym, defaultSymprec()) : null;
  if (cifLock) {
    state.wyckoff = { signature, tolerance, info: wyckoffRows(structure, { lock: cifLock }), error: null, source, lock: null, pending: true };
    renderWyckoff();
    const symprec = defaultSymprec();
    state.wyckoffTimer = window.setTimeout(async () => {
      let dataset = null;
      try {
        dataset = await analyzeStructureSymmetry(structure, symprec);
      } catch {
        // The declared symmetry is already shown; the letters stay '?'.
        if (token === state.wyckoffToken && state.wyckoff?.pending) state.wyckoff.pending = false;
        return;
      }
      if (token !== state.wyckoffToken) return;
      const lettered = buildCifWyckoffSymmetryState(structure, cifSym, symprec, { dataset }) ?? cifLock;
      const compact = String(dataset.hm_symbol ?? '?').replace(/\s+/g, '') || '?';
      state.wyckoff = {
        signature, tolerance, info: wyckoffRows(structure, { lock: lettered }), error: null, source, lock: null,
        detected: { spaceGroup: compact, number: dataset.number ?? null, tolerance: symprec },
      };
      if (state.signature === signature) renderWyckoff();
    }, WYCKOFF_DEBOUNCE_MS);
    return;
  }

  renderWyckoff(); // "Analysing…"
  state.wyckoffTimer = window.setTimeout(async () => {
    try {
      const dataset = await analyzeStructureSymmetry(structure, tolerance);
      if (token !== state.wyckoffToken) return;
      state.wyckoff = { signature, tolerance, info: wyckoffRows(structure, { dataset }), error: null, source, lock: null };
    } catch (error) {
      if (token !== state.wyckoffToken) return;
      state.wyckoff = { signature, tolerance, info: null, error: error?.message || String(error), source, lock: null };
    }
    if (state.signature === signature) renderWyckoff();
  }, WYCKOFF_DEBOUNCE_MS);
}

/** The tab row (only for a trajectory with run records) and the Run pane. */
function renderTabs() {
  const tabs = q('#fssTabs');
  const structurePane = q('#fssStructurePane');
  const runPane = q('#fssRunPane');
  if (!tabs || !structurePane || !runPane) return 'structure';
  const runs = selectedRuns();
  const tab = runs.length ? state.tab : 'structure';
  tabs.hidden = !runs.length;
  tabs.querySelectorAll('button[data-fss-tab]').forEach((button) => {
    const active = button.dataset.fssTab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  structurePane.hidden = tab !== 'structure';
  runPane.hidden = tab !== 'run';
  if (tab === 'run') {
    setHtml(runPane, runs.map((run, i) => `
      <section class="fss-block">
        <div class="fss-block-head">
          <span>${escapeHtml(runRecordTitle(run, i, runs.length))}</span>
          <button type="button" class="fss-copy-btn" data-copy-block="run:${i}" title="Copy this run's settings">⧉</button>
        </div>
        <div class="fss-table-wrap">
          <table class="fss-table fss-run-table"><tbody>
            ${runRecordRows(run).map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`).join('')}
          </tbody></table>
        </div>
      </section>`).join(''));
  }
  return tab;
}

/** Re-render the Run tab: a run on the shown trajectory started or ended. */
export function refreshRunSettings() {
  if (!root() || !isOpen()) return;
  renderTabs();
}

function render() {
  const el = root();
  if (!el) return;
  const structure = fileBrowser.selectedStructure;
  const empty = q('#fssEmpty');
  const body = q('#fssBody');
  if (!structure) {
    state.structure = null;
    state.signature = '';
    if (empty) empty.hidden = false;
    if (body) body.hidden = true;
    return;
  }
  if (empty) empty.hidden = true;
  if (body) body.hidden = false;
  state.structure = structure;
  state.signature = signatureOf(structure);
  if (!el.open) return; // folded: nothing to draw until it opens
  if (renderTabs() === 'run') return; // the structure pane is drawn when shown
  renderProperties(structure);
  renderLattice(structure);
  renderPositions(structure);
  scheduleWyckoff();
}

/** Re-render if the selected structure's geometry changed (an edit in the
 *  Modify Structure panel, a relaxation step, a frame switch); a no-op
 *  otherwise. Called from updateVisualization. */
export function refreshFileStructureSummary() {
  if (!root()) return;
  const structure = fileBrowser.selectedStructure;
  if (structure === state.structure) {
    // Folded: nothing of this structure is shown, and the geometry is re-read
    // on the next unfold — skip the per-atom signature entirely.
    if (!isOpen()) return;
    // Same geometry: only the energy / forces / stress can have changed (an
    // EFS evaluation, a relax or MD step) — re-render just those.
    if (signatureOf(structure) === state.signature) {
      renderProperties(structure);
      return;
    }
  }
  render();
}

// ---- build --------------------------------------------------------------------

/** Append the section to the Files window's body. Idempotent per body. */
export function addFileStructureSummary(body) {
  if (!body || body.querySelector(`#${ROOT_ID}`)) return;
  const details = document.createElement('details');
  details.id = ROOT_ID;
  details.className = 'fss';
  details.open = !!getPanelPref(OPEN_PREF);
  details.innerHTML = `
    <summary class="fss-summary">
      <span class="eos-collapsible-arrow">▶</span>
      <span class="fss-title">Parameters</span>
      <span class="fss-summary-actions">
        <button type="button" id="fssEditBtn" class="btn-mini highlight structure-edit-button" title="Modify structure: lattice, atoms, add and remove">✎</button>
      </span>
    </summary>
    <div class="fss-empty" id="fssEmpty">No structure loaded.</div>
    <div class="fss-body" id="fssBody" hidden>
      <div class="backend-potential-toggle fss-tabs" id="fssTabs" role="tablist" aria-label="Parameters" hidden>
        <button type="button" role="tab" data-fss-tab="structure" class="active" aria-selected="true">Structure</button>
        <button type="button" role="tab" data-fss-tab="run" aria-selected="false" title="What the MD run or relaxation that made this trajectory was run with">Run</button>
      </div>
      <div id="fssStructurePane">
      <div class="fss-props" id="fssProperties"></div>
      <section class="fss-block" id="fssStressBlock" hidden>
        <div class="fss-block-head">
          <span title="Compression positive: the pressure is the plain trace / 3">Stress tensor (GPa)</span>
          <button type="button" class="fss-copy-btn" data-copy-block="stress" title="Copy the stress tensor (GPa)">⧉</button>
        </div>
        <pre class="fss-pre" id="fssStress"></pre>
      </section>
      <section class="fss-block">
        <div class="fss-block-head">
          <span>Lattice vectors (Å)</span>
          <button type="button" class="fss-copy-btn" data-copy-block="lattice" title="Copy the lattice and its parameters">⧉</button>
        </div>
        <pre class="fss-pre" id="fssLattice"></pre>
        <div class="fss-params" id="fssParams"></div>
        <div class="fss-muted" id="fssSuNote" hidden title="Show CIF Errors in the Features window hides them">Errors from the CIF in parentheses: 5.4307(2) = 5.4307 ± 0.0002.</div>
      </section>
      <section class="fss-block">
        <div class="fss-block-head">
          <span id="fssPositionsHead">Fractional positions</span>
          <span class="fss-seg" role="group" aria-label="Coordinate system">
            <button type="button" id="fssFracBtn" class="active" title="Fractional coordinates">frac</button>
            <button type="button" id="fssCartBtn" title="Cartesian coordinates (Å)">cart</button>
          </span>
          <button type="button" class="fss-copy-btn" data-copy-block="positions" title="Copy every atom's position">⧉</button>
        </div>
        <div class="fss-table-wrap">
          <table class="fss-table">
            <thead><tr><th>#</th><th>El</th><th>x</th><th>y</th><th>z</th></tr></thead>
            <tbody id="fssPositionsBody"></tbody>
          </table>
        </div>
        <div class="fss-muted" id="fssPositionsNote"></div>
      </section>
      <section class="fss-block">
        <div class="fss-block-head">
          <span>Wyckoff positions</span>
          <button type="button" class="fss-copy-btn" data-copy-block="wyckoff" title="Copy the space group and Wyckoff positions">⧉</button>
        </div>
        <div class="fss-muted" id="fssSpaceGroup"></div>
        <div class="fss-table-wrap">
          <table class="fss-table" id="fssWyckoffTable" hidden>
            <thead><tr><th>El</th><th>Wyck.</th><th>x</th><th>y</th><th>z</th></tr></thead>
            <tbody id="fssWyckoffBody"></tbody>
          </table>
        </div>
      </section>
      </div>
      <div id="fssRunPane" hidden></div>
      <div class="fss-muted fss-status" id="fssStatus"></div>
    </div>
  `;
  body.appendChild(details);

  // Buttons inside <summary> must not toggle the fold.
  details.querySelector('.fss-summary-actions').addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const target = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!target) return;
    if (target.id === 'fssEditBtn') openModifyStructurePanel();
    else if (target.dataset.copyBlock) copyText(blockText(target.dataset.copyBlock), target);
  });

  // Block buttons copy their block; the frac/cart pair switches coordinates.
  // Values themselves are ordinary selectable text (see .fss-body's
  // user-select), so a click on them does nothing special.
  details.querySelector('#fssBody').addEventListener('click', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    const blockBtn = target.closest('[data-copy-block]');
    if (blockBtn) {
      copyText(blockText(blockBtn.dataset.copyBlock), blockBtn);
      return;
    }
    const tabBtn = target.closest('button[data-fss-tab]');
    if (tabBtn) {
      state.tab = tabBtn.dataset.fssTab === 'run' ? 'run' : 'structure';
      render();
      return;
    }
    if (target.id === 'fssFracBtn' || target.id === 'fssCartBtn') {
      state.cartesian = target.id === 'fssCartBtn';
      if (state.structure) renderPositions(state.structure);
    }
  });

  details.addEventListener('toggle', () => {
    setPanelPref(OPEN_PREF, details.open);
    if (details.open) render();
  });

  if (!subscribed) {
    subscribed = true;
    onActiveStructureChange(() => render());
    // "Show CIF Errors" flipped, or a CIF's errors were just read.
    document.addEventListener('crysviz:cif-errors-changed', () => render());
  }
  render();
}
