// Render3DFieldModule.js
// Scene-side handling of volumetric fields (cube, CHGCAR, WAVECAR): parsing
// into fields, the active field's isosurface and slices, periodic display
// bounds, and the field panel.
// Exports: createSlice(), clearField(), deleteField(), setActiveField(),
//   suggestIsoValue(), toggleFieldVisibility(), applyFieldPeriodicBounds(),
//   updateField(), parseCubeFile(), parseCHGCARFile(),
//   revealFieldPanelForCurrentStructure(), parseWavecarFile()

import * as THREE from "../external/three/three.module.js";

import { initializeWithPOSCAR } from '../ui/StructureInputModule.js';
import { fieldBrowser, updateFieldPanel, restoreStoredFieldSelection } from "../ui/FieldPanel.js";
import { app, groups, fileBrowser, general, structureShip } from '../state/store.js';
import { normalizePeriodicBounds } from './LatticeModule.js';
import { readCHGCARAsync } from "../io/ReadChgcarModule.js";
import { showLoadProgress, hideLoadProgress } from "./LoadProgressModule.js";
import { buildCubeStructure } from "../io/ReadCubeModule.js";
import { parseCube } from "../io/cubeParse.js";
import { countAtomsOutsideGrid } from "../io/cubeLayout.js";
import { applyFocusToField } from './FocusRegionModule.js';
import { readWAVECAR } from "../io/ReadWavecarModule.js";
import { Isosurface, FieldCatalog, FieldContainer, defaultIsoValue } from "../model/index.js";
import { choiceDialog, noticeDialog } from "../ui/ConfirmModal.js";
import { openPanel, refreshPanelAvailability } from "../ui/panels/PanelManager.js";





//------------------------------------------------------------
//  MARCHING CUBES  (Three.js built‑in)
//------------------------------------------------------------
function initIsosurfaceMesh(field) {

  const isosurface = new Isosurface(field);

  return isosurface;
}

function updateIsosurface(iso, useAbsoluteIsoValue = false) {
  if (!groups.isosurfaceGroup) {
    console.warn("No isosurface group to update");
    return;
  }

  groups.isosurfaceGroup.updateMesh(iso, useAbsoluteIsoValue);
}

export function createSlice(field, axis = "z", index = null) {
  const { nx, ny, nz, values, origin: _origin, voxel: _voxel } = field;

  let w, h, slice;

  if (axis === "x") {
    w = ny; h = nz;
    const i = index !== null ? index : Math.floor(nx/2);
    slice = new Float32Array(w * h);
    let p = 0;
    for (let y = 0; y < ny; y++) {
      for (let z = 0; z < nz; z++) {
        slice[p++] = values[i + nx*(y + ny*z)];
      }
    }
  }
  else if (axis === "y") {
    w = nx; h = nz;
    const j = index !== null ? index : Math.floor(ny/2);
    slice = new Float32Array(w * h);
    let p = 0;
    for (let x = 0; x < nx; x++) {
      for (let z = 0; z < nz; z++) {
        slice[p++] = values[x + nx*(j + ny*z)];
      }
    }
  }
  else {
    // Z slice
    w = nx; h = ny;
    const k = index !== null ? index : Math.floor(nz/2);
    slice = new Float32Array(w * h);
    let p = 0;
    for (let x = 0; x < nx; x++) {
      for (let y = 0; y < ny; y++) {
        slice[p++] = values[x + nx*(y + ny*k)];
      }
    }
  }

  // Normalize slice
  const min = Math.min(...slice);
  const max = Math.max(...slice);
  const norm = slice.map(v => (v - min) / (max - min));

  // Create colormap texture
  const tex = new THREE.DataTexture(norm, w, h, THREE.RedFormat, THREE.FloatType);
  tex.needsUpdate = true;

  const geom = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      sliceTex: { value: tex },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D sliceTex;
      varying vec2 vUv;

      vec3 colormap(float t) {
        // Inferno-like map
        return vec3(
          smoothstep(0.0,0.3,t),
          pow(t,1.5),
          pow(t,3.0)
        );
      }

      void main() {
        float v = texture2D(sliceTex, vUv).r;
        gl_FragColor = vec4(colormap(v), 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.userData.axis = axis;
  return mesh;
}

export function clearField() {
  if (groups.isosurfaceGroup) {
    groups.isosurfaceGroup.clearMesh();
    app.scene.remove(groups.isosurfaceGroup);
  }
}
export function deleteField() {
  if (groups.isosurfaceGroup) {
    groups.isosurfaceGroup.delete(); // also takes it out of the scene
    groups.isosurfaceGroup = null;
  }
  // No isosurface, no active field: the shown structure has none (or none
  // expanded yet), and holding on to the last one kept its grid alive.
  groups.activeField = null;
}

export function setActiveField(field, absoluteIsoValue = null) {
  clearField();

  if (absoluteIsoValue === null) {
    if (field.useAbsoluteIsoValue === null) {
      // A field that dips below zero gets the signed treatment (a positive and a
      // negative isosurface); one that does not only needs the positive half.
      //
      // Read from the field's own precomputed minimum rather than re-scanning
      // `values`. Every producer now fills the stats in (computeFieldStats /
      // wf_reduce_scalar), and the old full reduce cost a walk of a
      // multi-million-entry array on every field switch. The scan is kept only
      // as a fallback for a field that arrived without stats.
      const actualMinValue = Number.isFinite(field.minValue)
        ? field.minValue
        : field.values.reduce((m, v) => Math.min(m, v), Infinity);
      field.useAbsoluteIsoValue = actualMinValue < 0; // store in field for future reference
    }
    absoluteIsoValue = field.useAbsoluteIsoValue;
  }

  if (groups.isosurfaceGroup) {
    groups.isosurfaceGroup.delete();
    groups.isosurfaceGroup = null;
  }

  // determine iso if not provided
  const isosurface = initIsosurfaceMesh(field);

  groups.isosurfaceGroup = isosurface;
  groups.activeField = field;
}

/**
 * The isosurface level to start a field at.
 *
 * Prefers the marching-cubes WASM module, which already holds this field's
 * values and answers from one integer pass over all of them (a few ms on a
 * 120^3 grid). The JS implementation in model/CompositeField.js samples and
 * sorts instead — several times slower and only approximate — so it is the
 * fallback for a field that has no live isosurface yet, or a backend that
 * cannot compute one.
 *
 * @param {import('../model/Field.js').Field} field
 * @param {number} [fraction] target fraction of the cell inside the surface
 * @returns {number}
 */
export function suggestIsoValue(field, fraction = 0.05) {
  if (field && groups.activeField === field && groups.isosurfaceGroup) {
    const level = groups.isosurfaceGroup.defaultIsoValue(fraction);
    if (Number.isFinite(level) && level > 0) return level;
  }
  return defaultIsoValue(field, { volumeFraction: fraction });
}

export function toggleFieldVisibility(visible) {
  if (groups.activeField) {
    groups.activeField.isVisible = visible;
    if (groups.isosurfaceGroup) {
      groups.isosurfaceGroup.setVisible(visible);
    }
  }
}

/**
 * Point the live isosurface at the periodic display boundary
 * (general.periodicBounds, the Cell & Supercell panel's "Active Cell
 * Boundary"), the same region that decides which periodic atom images are
 * drawn: the field is repeated into every cell the boundary reaches and cut
 * off where the boundary stops part-way through one.
 *
 * With "Show Periodic Images" off there is no boundary in force for the atoms
 * either, so the field falls back to the plain unit cell.
 *
 * Cheap (no marching-cubes rerun) — call it whenever the boundary changes.
 */
export function applyFieldPeriodicBounds() {
  const isosurface = groups.isosurfaceGroup;
  if (!isosurface?.setPeriodicBounds) return;
  // The bounds are fractions of the STRUCTURE lattice; the field keeps its own
  // grid cell (not duplicated by a supercell), so the copies must repeat that
  // cell, gaps included, with the structure's lattice vectors.
  isosurface.setPeriodicBounds(
    general.showPeriodic ? normalizePeriodicBounds(general.periodicBounds) : undefined,
    fileBrowser.selectedStructure?.lattice ?? null);
}

export function updateField(iso = null) {
  if (!groups.activeField || !groups.isosurfaceGroup) {
    console.warn("No active field to update");
    return;
  }

  if (!groups.activeField.isVisible) {
    return;
  }

  clearField();
  const field = groups.activeField;

  // determine iso if not provided
  if (iso === null || iso === undefined) {
    if (field.isoValue !== 0) {
      iso = field.isoValue;
    }
    else {
      // Was the midpoint of [min, max], which only shows anything when the
      // values are spread evenly over that range — see suggestIsoValue().
      iso = suggestIsoValue(field);
      field.isoValue = iso; // store for future use
    }
  }

  //--------------------------------------------------------
  //  Build marching cubes isosurface in voxel space
  //--------------------------------------------------------
  updateIsosurface(iso, field.useAbsoluteIsoValue);

  // The rebuild replaced the surface geometry, so re-seat the boundary copies
  // (and their clipping) on it before it goes back into the scene.
  applyFieldPeriodicBounds();

  //--------------------------------------------------------
  //  Add to scene if not already there
  //--------------------------------------------------------
  app.scene.add(groups.isosurfaceGroup);
  // Fresh geometry: re-derive the per-vertex focus-region alpha for it.
  applyFocusToField();
}

/**
 * Point the field browser at a freshly-parsed container and draw its first
 * field. Shared by the eagerly-parsed field formats, whose fields are all in
 * memory by the time they get here.
 */
function adoptEagerFieldContainer(container) {
  if (!container) return;
  fieldBrowser.setCatalog(container.catalog);
  fieldBrowser.setSelectedField(0); // Select the first field by default
  const selectedField = fieldBrowser.selectedField;
  if (!selectedField) return;

  setActiveField(selectedField);
  updateField();
}

/**
 * Open a cube. It is parsed once, before anything is asked. A file whose atoms
 * lie outside its own grid box is a finite block rather than a periodic cell,
 * so (unless `periodic` is given) the user chooses how to load it.
 *
 * @param {string} content
 * @param {string} fileName
 * @param {{ periodic?: boolean }} [options] `true` / `false` skip the dialog
 * @returns {Promise<import('../model/index.js').StructureContainer | null>} null if cancelled
 */
export async function parseCubeFile(content, fileName, { periodic } = {}) {
  // A file that does not parse throws here, before any dialog. Errors
  // intentionally propagate to loadStructure and the host facade.
  const cube = parseCube(content);

  let asPeriodic = periodic;
  if (typeof asPeriodic !== 'boolean') {
    asPeriodic = true;
    const { outside, total } = countAtomsOutsideGrid(cube);
    if (outside > 0) {
      const choice = await choiceDialog(
        `${outside} of ${total} atoms in ${fileName} lie outside the grid box. `
          + 'The file may be a finite block of data rather than a periodic cell.',
        {
          title: 'Cube atoms outside the grid',
          choices: [
            {
              value: 'periodic', label: 'Periodic',
              description: 'Use the grid box as the unit cell and wrap every atom into it.',
            },
            {
              value: 'block', label: 'Not periodic',
              description: 'Keep the atoms where they are, in a padded box around the atoms and the grid.',
            },
            { value: 'cancel', label: 'Cancel', description: 'Do not load the file.' },
          ],
          cancelValue: 'cancel',
        });
      if (choice !== 'periodic' && choice !== 'block') return null;
      asPeriodic = choice === 'periodic';
    }
  }

  const result = buildCubeStructure(cube, fileName, { periodic: asPeriodic });

  adoptEagerFieldContainer(result.structure_with_field.volumetricFields);

  const container = initializeWithPOSCAR(result.structure_with_field, fileName);
  updateFieldPanel();
  console.log(`Cube file parsed successfully with ${result.structure_with_field.volumetricFields ? result.structure_with_field.volumetricFields.fields.length : 0} volumetric fields`);
  return container;
}

/**
 * Load a CHGCAR / ELFCAR. The numbers are read in a pool worker
 * (io/chgcarParse.js), so the view stays responsive; the strip along the top
 * of the view shows how far through the file it is.
 *
 * @param {import('../io/index.js').FileSource | Blob | string} content
 * @param {string} fileName
 * @param {string} [source] 'CHGCAR' or 'ELFCAR'
 */
export async function parseCHGCARFile(content, fileName, source = 'CHGCAR') {
  // Errors intentionally propagate to loadStructure and the host facade.
  showLoadProgress(0);
  try {
    // The read is most of the time; the last stretch of the strip is left
    // for building the scene, which runs here on the main thread.
    const result = await readCHGCARAsync(content, fileName, source,
      (percent) => showLoadProgress(0.9 * percent / 100));
    showLoadProgress(0.95);
    // Let that frame reach the screen before the main thread is busy again
    // (with a timeout: a hidden tab runs no animation frames).
    await new Promise((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0));
      setTimeout(resolve, 100);
    });

    adoptEagerFieldContainer(result.structure_with_field.volumetricFields);

    const container = initializeWithPOSCAR(result.structure_with_field, fileName);
    updateFieldPanel();
    showLoadProgress(1);
    console.log(`CHGCAR file parsed successfully with ${result.structure_with_field.volumetricFields ? result.structure_with_field.volumetricFields.fields.length : 0} volumetric fields`);
    return container;
  } finally {
    hideLoadProgress();
  }
}

//------------------------------------------------------------
//  WAVECAR
//------------------------------------------------------------

/** Largest tolerated per-component difference between two lattices, in Angstrom. */
const LATTICE_MATCH_TOLERANCE = 1e-3;

/** Componentwise comparison of two 3×3 lattices. */
function latticesMatch(a, b, tolerance = LATTICE_MATCH_TOLERANCE) {
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if (Math.abs((a[i]?.[j] ?? NaN) - (b[i]?.[j] ?? NaN)) > tolerance) return false;
    }
  }
  return true;
}

/** Largest per-component difference, for the dialog's detail block. */
function largestLatticeDeviation(a, b) {
  let worst = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      worst = Math.max(worst, Math.abs((a[i]?.[j] ?? 0) - (b[i]?.[j] ?? 0)));
    }
  }
  return worst;
}

/** Side-by-side lattice listing for the dialog. */
function describeLatticePair(structureLattice, wavecarLattice) {
  const row = (label, lattice) => [`${label}:`]
    .concat((lattice || []).map((v, i) => `  ${'abc'[i]}  `
      + v.map((x) => x.toFixed(4).padStart(10)).join(' ')))
    .join('\n');
  return `${row('Loaded structure', structureLattice)}\n\n${row('WAVECAR', wavecarLattice)}`;
}

/** The StructureContainer that owns a given structure, or null. */
function containerForStructure(structure) {
  if (!structure) return null;
  return structureShip.container.find((c) => c?.structures?.includes(structure)) || null;
}

/** What to call a structure when talking to the user about it. */
function structureDisplayName(structure) {
  const owner = containerForStructure(structure);
  if (owner?.fileName && owner.fileName !== 'Unspecified') return owner.fileName;
  const formula = structure?.uniqueElements?.join('');
  return formula || 'the loaded structure';
}

/**
 * Open the Volumetric Field window when the current structure has field data.
 *
 * A file carrying a volumetric field is nearly always opened *for* that field,
 * so leaving the panel collapsed in the dock hides the only reason the load
 * happened. Availability is refreshed first: the panel's `available()` gate
 * reads the catalog, which only became non-empty during this load.
 */
export function revealFieldPanelForCurrentStructure() {
  const catalog = fileBrowser.selectedStructure?.volumetricFields?.catalog;
  if (!catalog?.nodes?.length) return;
  refreshPanelAvailability();
  openPanel('field');
}

/**
 * Let the user open a structure file, and resolve once it has finished loading.
 *
 * The upload button's file input is wrapped rather than duplicated so the file
 * goes through exactly the same loader (format detection, registration, camera
 * fit) as any other structure — only the waiting is ours. Offered from the
 * cell-mismatch dialog, where "the WAVECAR is fine, the wrong structure is
 * selected" is a real possibility and the alternatives all mean losing the
 * atoms.
 *
 * @returns {Promise<boolean>} false if the file dialog was dismissed
 */
function promptForStructureFile() {
  const fileInput = /** @type {HTMLInputElement | null} */ (document.getElementById('fileInput'));
  if (!fileInput) {
    console.warn('WAVECAR: no structure file input to open.');
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    const previous = fileInput.onchange;
    let settled = false;

    const settle = (loaded) => {
      if (settled) return;
      settled = true;
      fileInput.onchange = previous;
      resolve(loaded);
    };

    fileInput.onchange = async (event) => {
      const files = /** @type {HTMLInputElement} */ (event.target).files;
      try {
        if (typeof previous === 'function') await previous.call(fileInput, event);
      } finally {
        settle(Boolean(files && files.length));
      }
    };

    // A dismissed file dialog fires no `change` event at all, and the window
    // regaining focus is the only notification of that; without this the
    // wrapper would sit there and hijack the user's next upload. The delay
    // gives a real selection time to fire `change` first.
    window.addEventListener('focus', () => setTimeout(() => settle(false), 500), { once: true });

    fileInput.click();
  });
}

/** The field lists changed (planes re-read them; see ui/PlanesPanel.js). */
function notifyFieldsChanged() {
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('crysviz:fields-changed'));
}

/**
 * Put a lazily-loaded field catalog (a WAVECAR's) on a structure and point the
 * field browser at it.
 *
 * A structure that already holds fields (a CHGCAR, a cube, an earlier
 * WAVECAR) keeps them: the new tree is added next to them, each file under its
 * own group (FieldCatalog.combine), instead of replacing the structure's
 * FieldContainer. The container's `fields` — what a .crysviz save stores —
 * stay the host file's own, and the field on screen stays selected. A
 * structure without fields gets a new container holding just this catalog.
 *
 * @param {any} structure
 * @param {import('../model/FieldCatalog.js').FieldCatalog} catalog
 * @param {{fileName: string, source: string, proxySource?: any,
 *          cellMismatch?: {structureLattice: number[][], fileLattice: number[][], deviation: number} | null}} options
 * @returns {FieldContainer} the structure's container afterwards
 */
export function attachFieldCatalog(structure, catalog, { fileName, source, proxySource = null, cellMismatch = null }) {
  const existing = structure.volumetricFields;
  if (existing?.catalog?.nodes?.length) {
    const previousSelection = fieldBrowser.selectedField;
    const combined = FieldCatalog.combine([
      { catalog: existing.catalog, label: existing.fileName },
      { catalog, label: fileName },
    ]);
    existing.catalog = combined;
    if (proxySource) existing.proxySource = proxySource;
    if (cellMismatch) existing.cellMismatch = cellMismatch;
    fieldBrowser.setCatalog(combined);
    // Keep showing whatever field was on screen (setCatalog picks the first).
    if (previousSelection && previousSelection !== fieldBrowser.selectedField) {
      fieldBrowser.selectField(previousSelection);
    }
    // A band picked before a reload is back with its file.
    restoreStoredFieldSelection(structure);
    notifyFieldsChanged();
    return existing;
  }

  const container = new FieldContainer({
    fileName,
    source,
    fields: [],          // nothing is loaded yet; the catalog is the source of truth
    catalog,
    proxySource,
  });
  container.cellMismatch = cellMismatch;
  structure.volumetricFields = container;
  fieldBrowser.setCatalog(catalog);
  restoreStoredFieldSelection(structure);
  notifyFieldsChanged();
  return container;
}

/**
 * Open a WAVECAR.
 *
 * Unlike the other field formats this does not parse anything up front — it
 * builds a proxy (`model/WavefunctionSource.js`) over the file and a catalog of
 * spin/k-point/band entries, none of which are loaded until the user asks.
 *
 * A WAVECAR carries the cell but no atomic positions, so it has to be shown
 * inside some structure. When the selected structure's lattice matches, it is
 * attached silently — the ordinary POSCAR-then-WAVECAR workflow, where there is
 * nothing to decide. Otherwise the user is asked, because all three answers are
 * legitimate and guessing would either lose data or silently misplace it.
 *
 * @param {import('../io/FileSource.js').FileSource} source
 * @param {string} fileName
 * @returns {Promise<import('../model/index.js').StructureContainer | null>} null if cancelled
 */
export async function parseWavecarFile(source, fileName) {
  // Header decode only. Throws (with a specific message) for an unknown RTAG or
  // a plane-wave count that cannot be reconciled with the cutoff — both better
  // surfaced now than on the first click. A non-collinear file is recognised
  // here too, and comes back with its bands split into spinor components.
  const result = await readWAVECAR(source, fileName);
  const wf = result.source;

  const selected = fileBrowser.selectedStructure;
  let matches = selected && latticesMatch(selected.lattice, wf.lattice);

  let attachTo = null;
  if (matches) {
    attachTo = selected;
  } else {
    const choices = [];
    choices.push({
      value: 'open',
      label: 'Open a different structure…',
      description: 'Load a structure file now and put the WAVECAR into that instead — for when '
        + 'the right structure simply is not the one selected.',
    });
    choices.push({
      value: 'standalone',
      label: 'Load as its own structure',
      description: "Use the WAVECAR's cell, with no atoms — the isosurface is shown in an "
        + 'empty box.',
    });
    if (selected) {
      choices.push({
        value: 'attach',
        label: `Add to the loaded structure (${selected.uniqueElements.join('') || 'current cell'})`,
        description: 'Use the loaded structure and its cell for the grid geometry, ignoring the '
          + "WAVECAR's own cell. The mismatch stays flagged in the field panel.",
      });
    }
    choices.push({ value: 'cancel', label: 'Cancel', description: 'Do not load the file.' });

    const message = selected
      ? `The cell in ${fileName} does not match the loaded structure.`
      : `${fileName} contains a cell but no atomic positions, and no structure is loaded to `
        + 'attach it to.';

    const choice = await choiceDialog(message, {
      title: 'WAVECAR cell does not match',
      choices,
      detail: selected ? describeLatticePair(selected.lattice, wf.lattice) : null,
      cancelValue: 'cancel',
    });

    if (choice === 'cancel' || choice === null) return null;
    if (choice === 'attach') attachTo = selected;
    if (choice === 'open') {
      // The structure the user picks becomes the host, and the cell question is
      // asked again against it: a matching cell attaches cleanly, a still-
      // mismatched one attaches with the flag rather than re-opening this
      // dialog on top of itself.
      if (!await promptForStructureFile()) return null;
      attachTo = fileBrowser.selectedStructure;
      matches = attachTo && latticesMatch(attachTo.lattice, wf.lattice);
      if (!attachTo) {
        console.warn('WAVECAR: no structure was loaded; falling back to its own cell.');
      }
    }
  }

  // When attaching to a structure whose cell differs, that structure's cell is
  // what everything else in the scene is drawn in, so the field grid has to be
  // expressed in it too or the isosurface would sit in a box of its own.
  const usingHostCell = Boolean(attachTo) && !matches;
  if (usingHostCell) wf.displayLattice = attachTo.lattice;

  const catalog = FieldCatalog.fromWavefunction(wf, { source: 'WAVECAR' });

  // Memory pressure: the proxy caches expanded wavefunctions under a fixed
  // budget and drops the least recently used ones, one at a time, once that
  // budget is reached. That is automatic and needs no input, but it is not
  // invisible — a band the user loaded earlier quietly goes back to showing
  // "Load" — so say it once, the first time it happens for this file. Repeating
  // it on every subsequent eviction would be noise: by then the behaviour is
  // known, and evictions are routine while browsing a large file.
  let evictionAnnounced = false;
  wf.onEvicted = ({ freed }) => {
    // The rows for the dropped bands must go back to their unloaded state.
    catalog.notify();
    if (evictionAnnounced) return;
    evictionAnnounced = true;
    noticeDialog(
      `${fileName} has filled the wavefunction memory budget, so the ${freed === 1
        ? 'least recently used wavefunction has' : `${freed} least recently used wavefunctions have`}`
      + ' been freed to make room. This happens automatically from now on, and the'
      + ' wavefunction currently being displayed is never freed.',
      {
        title: 'Freeing older wavefunctions',
        detail: 'Nothing is lost: anything freed can be loaded again from the file'
          + ' at any time, it simply has to be recomputed.',
      });
  };
  const cellMismatch = usingHostCell ? {
    structureLattice: attachTo.lattice,
    fileLattice: wf.lattice,
    deviation: largestLatticeDeviation(attachTo.lattice, wf.lattice),
  } : null;

  // The structure the field ends up in: the host, or (no host) the WAVECAR's
  // own cell, registered below.
  const attachOptions = { fileName, source: 'WAVECAR', proxySource: wf, cellMismatch };
  attachFieldCatalog(attachTo ?? result.structure, catalog, attachOptions);

  if (attachTo) {
    // No new file-browser row: the wavefunctions belong to a structure that is
    // already listed, so hand back that structure's existing container.
    const owner = containerForStructure(attachTo);
    if (owner) {
      console.log(`WAVECAR opened and attached to the selected structure — ${wf.describe()}`);
      announceWavecarLoaded(fileName, structureDisplayName(attachTo), wf);
      return owner;
    }
    // The selected structure is not in the file browser's registry — it was
    // built outside the normal load path (an addon, a test harness). Falling
    // through to register the WAVECAR's own cell is better than returning null,
    // which loadStructure would report as a failed load.
    console.warn('WAVECAR: the selected structure is not registered in the file browser; '
      + 'loading the file as its own entry instead.');
    attachFieldCatalog(result.structure, catalog, { ...attachOptions, cellMismatch: null });
  }

  const structureContainer = initializeWithPOSCAR(result.structure, fileName);
  console.log(`WAVECAR opened as its own structure — ${wf.describe()}`);
  announceWavecarLoaded(fileName, `${fileName} (its own cell, no atoms)`, wf);
  return structureContainer;
}

/**
 * Tell the user the file is in, and where.
 *
 * A WAVECAR shows nothing until a band is expanded, so a successful open looks
 * identical to nothing having happened — and the structure it landed on is
 * whatever happened to be selected, which is exactly what a user loading a
 * second file tends to have lost track of. Naming both, and offering the way
 * out, is cheaper than letting them discover the mistake three clicks later.
 *
 * Deliberately not awaited by the caller: the load is finished either way, and
 * blocking it would hold up the file browser behind a dialog.
 *
 * @param {string} fileName
 * @param {string} structureName
 * @param {import('../model/WavefunctionSource.js').WavefunctionSource} wf
 */
function announceWavecarLoaded(fileName, structureName, wf) {
  noticeDialog(
    `The ${fileName} file has been loaded into ${structureName} correctly, and its data can be `
    + 'toggled under the "Volumetric Field" panel.',
    { title: 'WAVECAR loaded', detail: wf.describe() });
}

// End of file
